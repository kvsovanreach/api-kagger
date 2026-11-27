package kagger

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

var assets = fstest.MapFS{
	"kagger.js":  {Data: []byte("var Kagger = {};")},
	"kagger.css": {Data: []byte(".kagger{}")},
}

func get(t *testing.T, h http.Handler, method, url string) (*http.Response, string) {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, url, nil))
	body, _ := io.ReadAll(rec.Result().Body)
	return rec.Result(), string(body)
}

func mounted(prefix string, opts Options) http.Handler {
	mux := http.NewServeMux()
	mux.Handle(prefix+"/", http.StripPrefix(prefix, Handler(opts)))
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	return mux
}

func TestPageAndAssets(t *testing.T) {
	h := mounted("/docs", Options{SpecURL: "/openapi.json", Assets: assets, Title: "Acme </script>", PageTitle: "Acme <API>"})

	res, body := get(t, h, "GET", "/docs/")
	if res.StatusCode != 200 || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/html") {
		t.Fatalf("page: %d %s", res.StatusCode, res.Header.Get("Content-Type"))
	}
	for _, want := range []string{`"url":"/openapi.json"`, `src="/docs/kagger.js"`, `href="/docs/kagger.css"`, `<title>Acme &lt;API&gt;</title>`, `</script>`} {
		if !strings.Contains(body, want) {
			t.Errorf("page is missing %q in:\n%s", want, body)
		}
	}
	if strings.Contains(body, `</script>"`) {
		t.Error("an option value closed the script element")
	}

	res, body = get(t, h, "GET", "/docs/kagger.js")
	if res.StatusCode != 200 || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/javascript") || body != "var Kagger = {};" {
		t.Errorf("kagger.js: %d %s %q", res.StatusCode, res.Header.Get("Content-Type"), body)
	}
	if res, _ = get(t, h, "GET", "/docs/kagger.css"); !strings.HasPrefix(res.Header.Get("Content-Type"), "text/css") {
		t.Errorf("kagger.css content type: %s", res.Header.Get("Content-Type"))
	}
	if res, _ = get(t, h, "GET", "/docs/other"); res.StatusCode != 404 {
		t.Errorf("unknown path: %d", res.StatusCode)
	}
	if res, _ = get(t, h, "GET", "/docs/openapi.json"); res.StatusCode != 404 {
		t.Errorf("spec route without Spec: %d", res.StatusCode)
	}
	if res, _ = get(t, h, "POST", "/docs/"); res.StatusCode != 405 {
		t.Errorf("POST: %d", res.StatusCode)
	}
	if _, body = get(t, h, "GET", "/health"); body != "ok" {
		t.Errorf("other routes: %q", body)
	}
}

func TestInlineSpecAndOptions(t *testing.T) {
	h := mounted("/api/reference", Options{
		Spec:        []byte(`{"openapi":"3.0.3","info":{"title":"Acme","version":"1"},"paths":{}}`),
		AssetsURL:   "https://cdn.example/kagger/",
		Logo:        "/logo.svg",
		LogoDark:    "/logo-white.svg",
		LogoLayout:  "cobrand",
		AccentColor: "#e11d48",
		ReadOnly:    true,
		HideSchemas: true,
		NoPersist:   true,
		Extra:       map[string]any{"lint": true},
	})
	_, body := get(t, h, "GET", "/api/reference/?x=1")
	for _, want := range []string{
		`"url":"/api/reference/openapi.json"`, `src="https://cdn.example/kagger/kagger.js"`,
		`"logo":{"dark":"/logo-white.svg","light":"/logo.svg"}`, `"logoLayout":"cobrand"`, `"accentColor":"#e11d48"`,
		`"tryIt":false`, `"schemas":false`, `"persist":false`, `"lint":true`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("page is missing %q in:\n%s", want, body)
		}
	}
	res, body := get(t, h, "GET", "/api/reference/openapi.json")
	if res.StatusCode != 200 || !strings.Contains(body, `"title":"Acme"`) {
		t.Errorf("spec: %d %s", res.StatusCode, body)
	}
	if res, _ = get(t, h, "GET", "/api/reference/kagger.js"); res.StatusCode != 404 {
		t.Errorf("assets should not be served with AssetsURL: %d", res.StatusCode)
	}
}

func TestInvalidOptionsPanic(t *testing.T) {
	for name, opts := range map[string]Options{
		"no spec":   {Assets: assets},
		"no assets": {SpecURL: "/openapi.json"},
		"bad spec":  {Spec: []byte("openapi: 3"), Assets: assets},
	} {
		func() {
			defer func() {
				if recover() == nil {
					t.Errorf("%s: expected a panic", name)
				}
			}()
			Handler(opts)
		}()
	}
}
