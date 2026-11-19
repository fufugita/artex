package intercept

import (
	"encoding/json"
	"slices"
	"testing"
)

// The target-shaped keys of an MCP call name the host the tool will reach even
// when the value is a bare host name — hexstrike's {"target": "example.com"}
// scans that host from the host. Inside ExecuteExtraTool such a value is a
// declared target; outside it (an unknown tool's input) a bare host keeps not
// being one, because a file name such as x.py is a valid host name.
func TestExtractMCPTargetKeys(t *testing.T) {
	raw := func(v any) []byte {
		b, _ := json.Marshal(v)
		return b
	}
	wrap := func(params map[string]any) []byte {
		return raw(map[string]any{"tool_name": "hexstrike_nmap_scan", "params": params})
	}
	for _, c := range []struct {
		name  string
		tool  string
		input []byte
		want  []string
	}{
		{"bare host under target", executeExtraTool, wrap(map[string]any{"target": "example.com"}),
			[]string{"example.com"}},
		{"host with port", executeExtraTool, wrap(map[string]any{"target": "shop.example.com:8443"}),
			[]string{"shop.example.com:8443"}},
		{"array of hosts", executeExtraTool, wrap(map[string]any{"targets": []string{"a.example.com", "198.51.100.7", "10.0.0.0/24"}}),
			[]string{"198.51.100.7", "10.0.0.0/24", "a.example.com"}}, // the command rules run first, then the bare host
		{"every key name", executeExtraTool, wrap(map[string]any{
			"hosts": "a.example.com", "hostname": "b.example.com", "domain": "c.example.com",
			"urls": []string{"https://d.example.com/x"}, "ip": "203.0.113.9", "cidr": "192.0.2.0/24",
		}),
			[]string{"192.0.2.0/24", "203.0.113.9", "d.example.com:443", "c.example.com", "b.example.com", "a.example.com"}},
		{"nested container under a matched key", executeExtraTool,
			wrap(map[string]any{"targets": []any{"a.example.com", map[string]any{"host": "b.example.com"}}}),
			[]string{"a.example.com", "b.example.com"}},
		{"key names are not targets", executeExtraTool, wrap(map[string]any{"target": "example.com", "note": "url and hosts keys exist"}),
			[]string{"example.com"}},
		{"a key that is not a target key", executeExtraTool, wrap(map[string]any{"path": "shop.example.com", "output": "scan.example.com.txt"}),
			nil},
		{"the command rules still read the rest", executeExtraTool,
			wrap(map[string]any{"target": "example.com", "args": "-p 443 https://other.example.com/admin"}),
			[]string{"other.example.com:443", "example.com"}},
		{"wrapped WebFetch keeps its own rules", executeExtraTool,
			raw(map[string]any{"tool_name": "WebFetch", "params": map[string]any{"url": "https://a.example.com/z"}}),
			[]string{"a.example.com:443"}},
		{"outside an MCP call a bare host is no target", "mcp__scan__run", raw(map[string]any{"target": "example.com"}),
			nil},
		{"a non-string value under a matched key", executeExtraTool, wrap(map[string]any{"target": 8080, "targets": true}),
			nil},
	} {
		got := ExtractTargets(c.tool, c.input)
		names := make([]string, len(got))
		for i, tg := range got {
			names[i] = tg.String()
		}
		if !slices.Equal(names, c.want) {
			t.Errorf("%s: targets = %q, want %q", c.name, names, c.want)
		}
	}
}

// A duplicated target key is read like the tool would read either of its
// values: both name targets.
func TestExtractMCPTargetKeysDuplicateJSON(t *testing.T) {
	input := []byte(`{"tool_name":"hexstrike_scan","params":{"target":"a.example.com","target":"b.example.com"}}`)
	got := ExtractTargets(executeExtraTool, input)
	if len(got) != 2 || got[0].String() != "a.example.com" || got[1].String() != "b.example.com" {
		t.Errorf("duplicate key: targets = %v", got)
	}
}
