package db

// Scope-derived pins, database side.
//
// See intercept/target_scope_pin.go for the rule. This file owns the two
// primitives behind it: which scope rows may authorize anything at all, and the
// writer that records the pin without going through an approval request.
//
// The authorization set is deliberately tiny. A row authorizes when it is
// source='manual' — the operator pushed it from the engagement (the naevis scope
// push) or added it in the console. Rows the engine derived on its own are
// excluded: 'agent' rows come from the goal decomposer and from planner
// widening, 'auto' rows come from every asset an intent inserted, and an
// enumeration that drifts must not be able to authorize its own drift.

import (
	"context"
	"errors"
	"sort"
	"time"
)

// AuthorizingScopeSources are the task_scope sources a pin may be derived from.
// Every other source is data the engine produced about a target, never a
// statement about what the operator authorized.
var AuthorizingScopeSources = []string{"manual"}

// DeclaredScopeRows returns the scope rows of a task that may authorize a
// scope-derived pin, in insertion order. Empty when the task has none.
func (d *DB) DeclaredScopeRows(taskID int64) ([]TaskScope, error) {
	rows, err := d.Query(`
SELECT ts.id, ts.kind, COALESCE(ts.domain,''), COALESCE(ts.net::text,''), COALESCE(ts.value,''), ts.source
FROM task_scope ts
WHERE ts.task_id=$1 AND ts.source = ANY($2::text[])
ORDER BY ts.id `, taskID, AuthorizingScopeSources)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TaskScope{}
	for rows.Next() {
		var t TaskScope
		if err := rows.Scan(&t.ID, &t.Kind, &t.Domain, &t.Net, &t.Value, &t.Source); err != nil {
			return nil, err
		}
		t.TaskID = taskID
		out = append(out, t)
	}
	return out, rows.Err()
}

// ErrScopePinEmpty refuses a scope-derived pin that would hold no address: the
// row would then read as an approval of nothing.
var ErrScopePinEmpty = errors.New("scope-derived pin: the target lists no resolved address")

// ErrTargetPinScope refuses a pin write outside the scope it belongs to.
var ErrTargetPinScope = errors.New("scope-derived pin: scope must name one task or one conversation")

// TargetPinSupersededByScope is the revoked_reason of the active pin a
// scope-derived pin replaced. The approval path leaves revoked_reason empty when
// it supersedes; a scope write says why, since no human watched it happen.
const TargetPinSupersededByScope = "superseded by a scope-derived pin"

// WriteScopePin inserts a pin the target gate derived from a declared scope row,
// superseding the active pin of the same key, and returns it.
//
// It is a second writer of target_pins next to writeTargetPin (the approval
// path). The invariants of the table hold for both: a version counts every pin
// the key ever had, a key has at most one active pin, and the write happens in
// one transaction.
func (d *DB) WriteScopePin(scope TargetScopeRef, t *InterceptTarget, decidedBy, note string) (*TargetPin, error) {
	if err := scope.check(); err != nil {
		return nil, errors.Join(ErrTargetPinScope, err)
	}
	pinned := make([]string, 0, len(t.ResolvedIPs))
	seen := map[string]bool{}
	for _, ip := range t.ResolvedIPs {
		if ip != "" && !seen[ip] {
			seen[ip] = true
			pinned = append(pinned, ip)
		}
	}
	if len(pinned) == 0 {
		return nil, ErrScopePinEmpty
	}
	sort.Strings(pinned)

	tx, err := d.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var version int
	if err := tx.QueryRow(`SELECT COALESCE(max(version),0)+1 FROM target_pins
WHERE `+targetPinScope+` AND host=$3 AND port=$4`, scope.TaskID, scope.ConversationID, t.Host, t.Port).Scan(&version); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`UPDATE target_pins SET status='superseded', revoked_at=now(), revoked_reason=$4
WHERE `+targetPinScope+` AND host=$3 AND port=$5 AND status='active'`,
		scope.TaskID, scope.ConversationID, t.Host, TargetPinSupersededByScope, t.Port); err != nil {
		return nil, err
	}
	var taskID, convID *int64
	if scope.TaskID > 0 {
		taskID = &scope.TaskID
	} else {
		convID = &scope.ConversationID
	}
	resolvedAt := t.ResolvedAt
	if resolvedAt.IsZero() {
		resolvedAt = time.Now().UTC()
	}
	pin, err := scanTargetPin(tx.QueryRow(`
INSERT INTO target_pins(task_id, conversation_id, host, port, version, pinned_ips, resolver, resolved_at, decided_by, decided_from, name_only_effective)
VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9, $10, $11)
RETURNING `+targetPinCols,
		taskID, convID, t.Host, t.Port, version, pinned, t.Resolver, resolvedAt,
		decidedBy, note, t.NameOnlyEffective))
	if err != nil {
		return nil, err
	}
	return pin, tx.Commit()
}

// ScopeCoversTask reports whether a declared scope row of the task covers host,
// and which row it is — the authorization behind a scope-derived pin. match is
// supplied by the caller so the matching rule lives in exactly one place
// (intercept.scopeHostMatches) and the two cannot drift apart.
func (d *DB) ScopeCoversTask(ctx context.Context, taskID int64, host string,
	match func(kind, domain, netValue, value, host string) bool) (TaskScope, bool, error) {
	rows, err := d.DeclaredScopeRows(taskID)
	if err != nil {
		return TaskScope{}, false, err
	}
	if err := ctx.Err(); err != nil {
		return TaskScope{}, false, err
	}
	var best TaskScope
	found := false
	for _, row := range rows {
		if !match(row.Kind, row.Domain, row.Net, row.Value, host) {
			continue
		}
		// The narrowest covering row wins: a subdomain row is reported over the
		// root_domain that also covers it, so the note on the pin names the most
		// specific authorization the operator gave.
		if !found || scopeRowSpecificity(row.Kind) > scopeRowSpecificity(best.Kind) {
			best, found = row, true
		}
	}
	return best, found, nil
}

// scopeRowSpecificity ranks scope row kinds by how narrow they are. Only the
// host-kinds that can authorize are ranked; anything else is 0.
func scopeRowSpecificity(kind string) int {
	switch kind {
	case "subdomain", "ip":
		return 3
	case "cidr":
		return 2
	case "root_domain":
		return 1
	}
	return 0
}
