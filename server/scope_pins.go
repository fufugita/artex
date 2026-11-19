package server

// scopeDerivedPins adapts the task scope table to the target gate: a host the
// engagement already authorized is pinned by the gate with decided_by = scope,
// instead of opening an approval card the operator would approve anyway. The
// rule itself (which rows count, why the pin is name-only) lives in
// intercept/target_scope_pin.go.

import (
	"context"
	"log"

	"github.com/Autumn-27/artex/db"
	"github.com/Autumn-27/artex/intercept"
)

// scopeAuthorizer answers the gate's question about one host.
type scopeAuthorizer struct{ pg *db.DB }

func (a scopeAuthorizer) ScopeCovers(ctx context.Context, taskID int64, host string) (db.TaskScope, bool) {
	row, ok, err := a.pg.ScopeCoversTask(ctx, taskID, host, intercept.ScopeHostMatches)
	if err != nil {
		// Falling through to the approval path is the safe answer: the operator
		// sees the card and decides. Logged because a scope read that keeps
		// failing means the pin path is silently off.
		log.Printf("[target-gate] scope lookup failed task=%d host=%s: %v", taskID, host, err)
		return db.TaskScope{}, false
	}
	return row, ok
}
