package intercept

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/Autumn-27/artex/db"
)

// fakeScope answers scope coverage from a table and counts the writes the gate
// makes on its own.
type fakeScope struct {
	rows    map[string]db.TaskScope
	err     error
	written []writtenScopePin
}

type writtenScopePin struct {
	host      string
	port      int
	decidedBy string
	note      string
	nameOnly  bool
}

func (s *fakeScope) ScopeCovers(_ context.Context, _ int64, host string) (db.TaskScope, bool) {
	if s.err != nil {
		return db.TaskScope{}, false
	}
	row, ok := s.rows[host]
	return row, ok
}

// WriteScopePin makes the fake store a scopePinWriter: it records the pin the
// way the real writer does, so the gate's follow-up lookup sees it.
func (s *fakeStore) WriteScopePin(_ db.TargetScopeRef, t *db.InterceptTarget, decidedBy, note string) (*db.TargetPin, error) {
	pin := s.approve(TargetRequest{Host: t.Host, Port: t.Port, ResolvedIPs: t.ResolvedIPs})
	pin.DecidedBy, pin.DecidedFrom, pin.NameOnlyEffective = decidedBy, note, t.NameOnlyEffective
	return pin, nil
}

func (s *fakeScope) writer(store *fakeStore) *fakeScope {
	return s
}

func (g *gateFixture) withScope(rows map[string]db.TaskScope) *fakeScope {
	s := &fakeScope{rows: rows}
	g.ic.SetScopeAuthorizer(s)
	return s
}

// A host named by a declared scope row of the task needs no approval: the gate
// pins it itself, name-only, and says where the authorization came from.
func TestGatePinsScopeRowWithoutApproval(t *testing.T) {
	g := newGate(t)
	g.res.set("mcstaging2.agro.prebanco.com.br", "203.0.113.9")
	g.withScope(map[string]db.TaskScope{
		"mcstaging2.agro.prebanco.com.br": {ID: 311, Kind: "subdomain", Domain: "mcstaging2.agro.prebanco.com.br", Source: "manual"},
	})

	v := g.fetch("https://mcstaging2.agro.prebanco.com.br/loja/")
	if v.res.Code != "" || len(v.reqs) != 0 {
		t.Fatalf("requests=%+v result=%+v, want the call to pass with a scope-derived pin", v.reqs, v.res)
	}
	pin := g.store.active("mcstaging2.agro.prebanco.com.br", 443)
	if pin == nil {
		t.Fatal("no pin written for the scope-covered host")
	}
	if pin.DecidedBy != "scope" {
		t.Fatalf("decided_by=%q, want scope", pin.DecidedBy)
	}
	if !pin.NameOnlyEffective {
		t.Fatal("a scope-derived pin must be name-only: the scope authorizes a name, not today's addresses")
	}
	if pin.DecidedFrom == "" || !slices.Contains([]string{"naevis scope subdomain mcstaging2.agro.prebanco.com.br (source: manual)"}, pin.DecidedFrom) {
		t.Fatalf("decided_from=%q, want the scope row that authorized it", pin.DecidedFrom)
	}
}

// A host outside every declared row still needs a human.
func TestGateStillAsksOutsideScopeRows(t *testing.T) {
	g := newGate(t)
	g.res.set("other.example.net", "198.51.100.4")
	g.withScope(map[string]db.TaskScope{
		"mcstaging2.agro.prebanco.com.br": {ID: 311, Kind: "subdomain", Domain: "mcstaging2.agro.prebanco.com.br", Source: "manual"},
	})

	req := g.requests("out-of-scope host", g.fetch("https://other.example.net/"))
	if req.Host != "other.example.net" {
		t.Fatalf("request=%+v, want the out-of-scope host", req)
	}
	if pin := g.store.active("other.example.net", 443); pin != nil {
		t.Fatalf("a pin was written for an uncovered host: %+v", pin)
	}
}

// An authorization lookup that fails must neither approve nor block: the call
// falls through to a normal request.
func TestGateScopeLookupFailureFallsBackToApproval(t *testing.T) {
	g := newGate(t)
	g.res.set("app.example.com", "203.0.113.7")
	s := g.withScope(nil)
	s.err = errors.New("db is down")

	g.requests("lookup error", g.fetch(appURL))
}

// With no authorizer wired (every interceptor but the server's), nothing is
// derived: the gate behaves exactly as before.
func TestGateWithoutScopeAuthorizerAsks(t *testing.T) {
	g := newGate(t)
	g.res.set("app.example.com", "203.0.113.7")
	g.requests("no authorizer", g.fetch(appURL))
	if pin := g.store.active("app.example.com", 443); pin != nil {
		t.Fatalf("a pin was written without an authorizer: %+v", pin)
	}
}

// A conversation-scoped interceptor has no task, so it has no engagement scope
// to lean on.
func TestGateScopeRowsNeedATask(t *testing.T) {
	g := newGate(t)
	g.scope.TaskID = ""
	g.res.set("app.example.com", "203.0.113.7")
	s := g.withScope(map[string]db.TaskScope{
		"app.example.com": {ID: 1, Kind: "subdomain", Domain: "app.example.com", Source: "manual"},
	})

	g.requests("conversation scope", g.fetch(appURL))
	if len(s.rows) != 1 {
		t.Fatal("test setup changed")
	}
	if pin := g.store.active("app.example.com", 443); pin != nil {
		t.Fatalf("a pin was written for a conversation: %+v", pin)
	}
}

// The matching rule: a row covers its own name, a root domain covers its
// subdomains, an ip row covers its address, a cidr covers its range, and
// nothing else does.
func TestScopeHostMatches(t *testing.T) {
	cases := []struct {
		name                                string
		kind, domain, netValue, value, host string
		want                                bool
	}{
		{"exact subdomain row", "subdomain", "app.example.com", "", "", "app.example.com", true},
		{"subdomain row does not cover the root", "subdomain", "app.example.com", "", "", "example.com", false},
		{"subdomain row does not cover a sibling", "subdomain", "app.example.com", "", "", "api.example.com", false},
		{"root domain covers itself", "root_domain", "example.com", "", "", "example.com", true},
		{"root domain covers a subdomain", "root_domain", "example.com", "", "", "deep.app.example.com", true},
		{"root domain does not cover a lookalike suffix", "root_domain", "example.com", "", "", "notexample.com", false},
		{"trailing dot and case", "subdomain", "App.Example.com.", "", "", "app.example.com", true},
		{"ip row covers its address", "ip", "", "", "203.0.113.7", "203.0.113.7", true},
		{"ip row does not cover another", "ip", "", "", "203.0.113.7", "203.0.113.8", false},
		{"cidr covers an address", "cidr", "", "10.0.0.0/24", "", "10.0.0.42", true},
		{"cidr does not cover outside", "cidr", "", "10.0.0.0/24", "", "10.0.1.42", false},
		{"cidr does not cover a name", "cidr", "", "10.0.0.0/24", "", "app.example.com", false},
		{"company rows authorize nothing", "company", "", "", "acme", "acme.com", false},
		{"keyword rows authorize nothing", "keyword", "", "", "e-agro", "e-agro.com.br", false},
		{"empty host", "root_domain", "example.com", "", "", "", false},
	}
	for _, c := range cases {
		if got := ScopeHostMatches(c.kind, c.domain, c.netValue, c.value, c.host); got != c.want {
			t.Errorf("%s: ScopeHostMatches(%q,%q,%q,%q,%q)=%v, want %v",
				c.name, c.kind, c.domain, c.netValue, c.value, c.host, got, c.want)
		}
	}
}
