package intercept

// Scope-derived pins.
//
// The engagement scope pushed by naevis (the operator's engagement choke point)
// is already an authorization: every host in it was named on the rules of
// engagement and recorded in the engagement's scope.json before the task
// existed. Asking a human to approve those hosts again is a second, weaker
// signature on a decision already taken — and it is where most of the approval
// cards come from. In one engagement, 35 of 105 manual approvals were nothing
// but DNS drift on hosts the operator had already scoped.
//
// A scope-derived pin closes that gap: when a gated call names a host that a
// declared scope row of the task covers, the gate writes the pin itself, with
// decided_by = scope and name_only_effective = true. Two guards keep it from
// widening the gate:
//
//   - Only source='manual' rows count. Those are the rows the operator pushed
//     (or added in the console); rows the engine derived on its own — 'agent'
//     and 'auto', which is where an enumeration can drift — never authorize.
//   - The pin is name-only: it is a statement about the name, not about the
//     addresses resolved that moment. A scope row is a name; a CDN's addresses
//     change daily, and pinning today's would fail tomorrow for no security
//     reason at all.
//
// Asset block rules and stored exemptions are evaluated before this: a scope
// row never lifts a block.

import (
	"context"
	"net/netip"
	"strings"

	"github.com/Autumn-27/artex/db"
)

// scopeDerivedBy is the decided_by of a pin the gate wrote from a scope row. It
// appears in the pin list, so it says where the authorization came from instead
// of naming a person who never clicked.
const scopeDerivedBy = "scope"

// scopeNotePrefix is the decided_from prefix of a scope-derived pin: the
// engagement trail the authorization came from, followed by the row that
// matched.
const scopeNotePrefix = "naevis scope"

// scopeAuthorizer answers whether a declared scope row of a task covers one
// host. The database implements it; a nil authorizer disables scope-derived
// pins, which is the state of every interceptor but the server's.
type scopeAuthorizer interface {
	// ScopeCovers returns the row that authorizes host in scope, or false when
	// no declared row covers it. An error is reported as false: a lookup that
	// fails must neither approve nor block a call.
	ScopeCovers(ctx context.Context, taskID int64, host string) (db.TaskScope, bool)
}

// SetScopeAuthorizer wires the scope authorizer. nil disables scope-derived
// pins.
func (i *Interceptor) SetScopeAuthorizer(a scopeAuthorizer) {
	i.mu.Lock()
	i.scopeAuth = a
	i.mu.Unlock()
}

func (i *Interceptor) scopeAuthorizer() scopeAuthorizer {
	i.mu.RLock()
	defer i.mu.RUnlock()
	return i.scopeAuth
}

// scopePin looks up the authorization for one uncovered target and, when there
// is one, writes the pin. Every failure returns (nil, false) and the caller
// falls through to a normal approval request: a scope lookup that errors must
// never approve a call.
func (c *targetCheck) scopePin(ct *checkedTarget) (*db.TargetPin, bool) {
	auth := c.i.scopeAuthorizer()
	if auth == nil || c.ref.TaskID == 0 {
		return nil, false
	}
	row, ok := auth.ScopeCovers(c.ctx, c.ref.TaskID, ct.Host)
	if !ok {
		return nil, false
	}
	writer, ok := c.i.targets.(scopePinWriter)
	if !ok {
		return nil, false
	}
	pin, err := writer.WriteScopePin(c.ref, &db.InterceptTarget{
		Host: ct.Host, Port: ct.Port, Kind: ct.Kind, ResolvedIPs: ct.ips,
		Resolver: ct.resolver, ResolvedAt: ct.resolvedAt, Reason: "scope",
		NameOnlyEffective: true,
	}, scopeDerivedBy, scopePinNote(row))
	if err != nil {
		return nil, false
	}
	return pin, true
}

// scopePinNote is the decided_from of a scope-derived pin: the engagement scope
// row that authorized it, so the pin list answers "why is this approved?".
func scopePinNote(row db.TaskScope) string {
	var b strings.Builder
	b.WriteString(scopeNotePrefix)
	if row.Kind != "" {
		b.WriteString(" ")
		b.WriteString(row.Kind)
	}
	if name := scopeRowName(row); name != "" {
		b.WriteString(" ")
		b.WriteString(name)
	}
	if row.Source != "" {
		b.WriteString(" (source: ")
		b.WriteString(row.Source)
		b.WriteString(")")
	}
	return b.String()
}

// scopeRowName is the value a scope row authorizes: a domain, a network or an
// address, whichever the row kind uses.
func scopeRowName(row db.TaskScope) string {
	switch {
	case row.Domain != "":
		return row.Domain
	case row.Net != "":
		return row.Net
	default:
		return row.Value
	}
}

// ScopeHostMatches reports whether a declared scope row covers host. host is
// already normalized by the gate (lowercase, no trailing dot).
//
// The predicate is strict on purpose: a row covers its own name and, for a root
// domain, that domain's subdomains — nothing else. company, icp and keyword rows
// are coverage scope, not host names, so they authorize nothing.
//
// Exported because the database side calls it with rows it read: the rule lives
// here, in one place, and cannot drift from the gate.
func ScopeHostMatches(kind, domain, netValue, value, host string) bool {
	target := canonicalHost(host)
	if target == "" {
		return false
	}
	switch kind {
	case "root_domain", "subdomain":
		d := canonicalHost(domain)
		if d == "" {
			return false
		}
		if target == d {
			return true
		}
		return kind == "root_domain" && strings.HasSuffix(target, "."+d)
	case "ip":
		a, err := netip.ParseAddr(target)
		if err != nil {
			return false
		}
		v := strings.TrimSpace(value)
		if v == "" {
			v = strings.SplitN(strings.TrimSpace(netValue), "/", 2)[0]
		}
		if parsed, perr := netip.ParseAddr(v); perr == nil {
			return parsed == a
		}
		return false
	case "cidr":
		prefix, err := netip.ParsePrefix(strings.TrimSpace(netValue))
		if err != nil {
			return false
		}
		a, err := netip.ParseAddr(target)
		if err != nil {
			return false
		}
		return prefix.Contains(a)
	}
	return false
}

// canonicalHost lowercases a host and drops a trailing dot, so a scope row
// written as "app.example.com." and a call naming "app.example.com" agree.
func canonicalHost(h string) string {
	return strings.TrimSuffix(strings.ToLower(strings.TrimSpace(h)), ".")
}

// scopePinWriter is implemented by the store that can persist a scope-derived
// pin. It is separate from targetStore so the approval-only stores in tests are
// not dragged into the write path.
type scopePinWriter interface {
	WriteScopePin(scope db.TargetScopeRef, t *db.InterceptTarget, decidedBy, note string) (*db.TargetPin, error)
}
