package kagger

import (
	"compress/gzip"
	"html"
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

// has reports whether the page contains want, either as written or inside the HTML-escaped
// options of the data-kagger attribute.
func has(body, want string) bool {
	return strings.Contains(body, want) || strings.Contains(html.UnescapeString(body), want)
}

func newRecorder(h http.Handler, req *http.Request) string {
	rec := httptest.NewRecorder()
	req.RequestURI = req.URL.RequestURI()
	h.ServeHTTP(rec, req)
	return rec.Body.String()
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
		if !has(body, want) {
			t.Errorf("page is missing %q in:\n%s", want, body)
		}
	}
	if strings.Count(body, "<script") != 1 || strings.Contains(body, "Kagger.mount") {
		t.Error("the page must load the bundle and contain no inline script")
	}
	if !strings.Contains(body, `rel="icon" href="/docs/kagger.svg"`) {
		t.Error("the page has no icon link")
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
		if !has(body, want) {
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

func TestAssetCompressionAndCaching(t *testing.T) {
	big := fstest.MapFS{
		"kagger.js":  {Data: []byte(strings.Repeat(`console.log("kagger");`, 2000))},
		"kagger.css": {Data: []byte("body{}")},
	}
	h := mounted("/docs", Options{SpecURL: "/openapi.json", Assets: big})
	request := func(headers map[string]string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/docs/kagger.js", nil)
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	plain := request(nil)
	if plain.Header().Get("Content-Encoding") != "" || plain.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("plain: %v", plain.Header())
	}
	packed := request(map[string]string{"Accept-Encoding": "br, gzip"})
	if packed.Header().Get("Content-Encoding") != "gzip" || packed.Body.Len() >= plain.Body.Len()/10 || packed.Header().Get("Vary") != "Accept-Encoding" {
		t.Errorf("gzip: %v, %d bytes of %d", packed.Header(), packed.Body.Len(), plain.Body.Len())
	}
	reader, err := gzip.NewReader(packed.Body)
	if err != nil {
		t.Fatal(err)
	}
	if unpacked, _ := io.ReadAll(reader); string(unpacked) != plain.Body.String() {
		t.Error("the gzipped body does not unpack to the original")
	}
	if packed.Header().Get("ETag") == plain.Header().Get("ETag") {
		t.Error("the two encodings share an ETag")
	}
	again := request(map[string]string{"Accept-Encoding": "gzip", "If-None-Match": packed.Header().Get("ETag")})
	if again.Code != 304 || again.Body.Len() != 0 {
		t.Errorf("revalidation: %d with %d bytes", again.Code, again.Body.Len())
	}
	if refused := request(map[string]string{"Accept-Encoding": "gzip;q=0"}); refused.Header().Get("Content-Encoding") != "" {
		t.Error("gzip;q=0 was ignored")
	}
}

func TestOnlyTheSameOriginMayFrameTheDocsByDefault(t *testing.T) {
	header := func(opts Options) http.Header {
		opts.SpecURL, opts.AssetsURL = "/openapi.json", "/static"
		res, _ := get(t, mounted("/docs", opts), "GET", "/docs/")
		return res.Header
	}
	if h := header(Options{}); h.Get("Content-Security-Policy") != "frame-ancestors 'self'" || h.Get("X-Frame-Options") != "SAMEORIGIN" {
		t.Errorf("default: %v", h)
	}
	if h := header(Options{AllowFraming: "https://portal.example.com"}); h.Get("Content-Security-Policy") != "frame-ancestors 'self' https://portal.example.com" || h.Get("X-Frame-Options") != "" {
		t.Errorf("named origin: %v", h)
	}
	if h := header(Options{AllowFraming: "*"}); h.Get("Content-Security-Policy") != "" || h.Get("X-Frame-Options") != "" {
		t.Errorf("no restriction: %v", h)
	}
}
