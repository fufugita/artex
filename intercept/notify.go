package intercept

// Outbound notification of approval-gate events to the operator's engagement
// trail. The bridge is the naevis `serve` API (POST /activity) which appends
// to the active engagement's activity.jsonl — the same trail the
// naevis-approval-watch timer tails for Pushover delivery. Everything here is
// best-effort and fail-open: the gate itself must never depend on the bridge
// being up.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"time"
)

// bridgeURL is the naevis serve bridge. Overridable for tests.
var bridgeURL = defaultBridgeURL()

// defaultBridgeURL is the naevis serve bridge. Port 9877 rather than the CLI's
// 9876 default: Burp Suite's MCP bridge binds 9876 on any host that runs it, and
// a gate event posted there is accepted by Burp instead of reaching the ledger.
// Set NAEVIS_BRIDGE_URL when the bridge runs on another host (e.g. the console
// container reaching hanu's bridge over the tailnet).
func defaultBridgeURL() string {
	if v := os.Getenv("NAEVIS_BRIDGE_URL"); v != "" {
		return v
	}
	return "http://127.0.0.1:9877"
}

// NotifyApproval posts one approval-gate event to the engagement trail. Safe
// to call from any goroutine; never blocks longer than 2s and never errors
// upward — a missing bridge is the normal case (no serve running).
func NotifyApproval(kind, detail string) {
	if bridgeURL == "" {
		return
	}
	body, err := json.Marshal(map[string]string{"kind": kind, "detail": detail})
	if err != nil {
		return
	}
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Post(bridgeURL+"/activity", "application/json", bytes.NewReader(body))
	if err != nil {
		return
	}
	resp.Body.Close()
}

// SetBridgeURL overrides the bridge endpoint (tests). Empty disables notifies.
func SetBridgeURL(u string) { bridgeURL = u }
