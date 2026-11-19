package server

import (
	"slices"
	"testing"
)

// applyCaptureProxyEnv sets the proxy address and CA path on a marked row's env
// when capture is on, strips them when it is off, and leaves everything else —
// including the ARTEX_CAPTURE_PROXY marker — alone.
func TestApplyCaptureProxyEnv(t *testing.T) {
	const proxy = "http://127.0.0.1:8788"
	const cert = "/app/keys/proxy-ca.pem"

	marked := func() map[string]string {
		return map[string]string{
			"ARTEX_CAPTURE_PROXY": "1",
			"HOME":                "/root",
		}
	}

	t.Run("capture on sets proxy and CA", func(t *testing.T) {
		env := marked()
		if !applyCaptureProxyEnv(env, proxy, cert) {
			t.Fatal("capture on: env unchanged")
		}
		for _, k := range []string{"HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"} {
			if env[k] != proxy {
				t.Errorf("%s = %q, want %q", k, env[k], proxy)
			}
		}
		for _, k := range []string{"NO_PROXY", "no_proxy"} {
			if env[k] == "" {
				t.Errorf("%s empty: loopback would go through the proxy", k)
			}
		}
		for _, k := range proxyCAKeys {
			if env[k] != cert {
				t.Errorf("%s = %q, want %q", k, env[k], cert)
			}
		}
		if env["ARTEX_CAPTURE_PROXY"] != "1" || env["HOME"] != "/root" {
			t.Error("capture on: marker or unrelated env lost")
		}
	})

	t.Run("capture off strips proxy and CA", func(t *testing.T) {
		env := marked()
		if !applyCaptureProxyEnv(env, proxy, cert) {
			t.Fatal("capture on: env unchanged")
		}
		if !applyCaptureProxyEnv(env, "", "") {
			t.Fatal("capture off: strip changed nothing")
		}
		for _, k := range slices.Concat(proxyEnvKeys, proxyCAKeys) {
			if _, ok := env[k]; ok {
				t.Errorf("%s survived the strip: the row loses the network only while capture is on", k)
			}
		}
		if env["ARTEX_CAPTURE_PROXY"] != "1" {
			t.Error("capture off: marker lost, the row would no longer be synced")
		}
	})

	t.Run("idempotent", func(t *testing.T) {
		env := marked()
		applyCaptureProxyEnv(env, proxy, cert)
		if applyCaptureProxyEnv(env, proxy, cert) {
			t.Error("second application changed the env")
		}
	})

	t.Run("no CA cert keeps the proxy but strips the CA keys", func(t *testing.T) {
		env := marked()
		applyCaptureProxyEnv(env, proxy, "")
		if env["HTTPS_PROXY"] != proxy {
			t.Error("proxy address not set")
		}
		for _, k := range proxyCAKeys {
			if _, ok := env[k]; ok {
				t.Errorf("%s set without a CA: the MITM cert would fail verification", k)
			}
		}
	})
}
