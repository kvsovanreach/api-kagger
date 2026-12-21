// Package kagger serves the Kagger API reference from a Go HTTP server.
//
// The handler is a plain http.Handler, so it works with net/http and with
// routers that accept one (chi, gorilla/mux) or can wrap one (gin.WrapH,
// echo.WrapHandler):
//
//	//go:embed kagger.js kagger.css
//	var assets embed.FS
//
//	mux.Handle("/docs/", http.StripPrefix("/docs", kagger.Handler(kagger.Options{
//		SpecURL: "/openapi.json",
//		Assets:  assets,
//	})))
//
// Copy kagger.js and kagger.css from the Kagger build (dist/lib) next to your
// code so they can be embedded, or set AssetsURL to load them from elsewhere.
package kagger

import (
	"bytes"
	"compress/gzip"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"html"
	"io/fs"
	"net/http"
	"strconv"
	"strings"
	"sync"
)

// Options configures the reference page. The zero value of every field means
// "use Kagger's default".
type Options struct {
	// SpecURL is where the OpenAPI document is served. Required unless Spec is set.
	SpecURL string
	// Spec is the OpenAPI document itself (JSON). When set, the handler serves it
	// at <mount>/openapi.json and SpecURL is ignored.
	Spec []byte

	// Assets holds kagger.js and kagger.css at its root. Required unless AssetsURL is set.
	Assets fs.FS
	// AssetsURL loads kagger.js and kagger.css from this URL instead of Assets.
	AssetsURL string

	// PageTitle is the page's <title>. Default "API reference".
	PageTitle string
	// Title is the name shown in the top bar.
	Title string
	// Logo is the URL of your logo; LogoDark, if set, is used in the dark theme.
	Logo     string
	LogoDark string
	// LogoLayout is "replace" (default) or "cobrand" to keep the Kagger mark beside yours.
	LogoLayout string
	// AccentColor is the brand colour; AccentColorDark, if set, is used in the dark theme.
	AccentColor     string
	AccentColorDark string
	// Theme is "light", "dark" or "auto".
	Theme string
	// DefaultServer selects a server by URL on load.
	DefaultServer string
	// ReadOnly hides the request console.
	ReadOnly bool
	// HideSchemas hides the Schemas section.
	HideSchemas bool
	// NoPersist stops Kagger remembering inputs and history in the browser.
	NoPersist bool

	// AllowFraming says who may show the docs in a frame. Empty (the default) means only pages on
	// the same origin: the console sends requests with the visitor's credentials, so another site
	// must not be able to frame it. Give the origins that may ("https://portal.example.com"), or
	// "*" for no restriction.
	AllowFraming string

	// Audience says who is asking, per request. When set, the document in Spec is served
	// without what that visitor may not see (see FilterSpec), and is never cached.
	Audience func(*http.Request) Audience

	// Extra holds any other Kagger option by its JavaScript name, for options
	// this struct has no field for (for example "specs", "pages" or "oauth").
	Extra map[string]any
}

var assetTypes = map[string]string{
	"/kagger.js":  "text/javascript; charset=utf-8",
	"/kagger.css": "text/css; charset=utf-8",
	// The Khmer glyphs of the typeface; the page asks for it only when it shows Khmer text.
	"/kagger-khmer.css": "text/css; charset=utf-8",
	// The mark, used as the page's icon.
	"/kagger.svg": "image/svg+xml",
}

// Handler returns an http.Handler that serves the reference page at its root,
// together with its script and stylesheet. Mount it with http.StripPrefix.
// It panics if the options cannot work, so a mistake shows at start-up.
func Handler(opts Options) http.Handler {
	if err := opts.validate(); err != nil {
		panic(err)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		// What StripPrefix removed is where we are mounted; links must include it.
		mount := strings.TrimSuffix(strings.TrimSuffix(r.RequestURI, "?"+r.URL.RawQuery), r.URL.Path)
		mount = strings.TrimRight(mount, "/")
		path := "/" + strings.Trim(r.URL.Path, "/")

		// Never let a browser guess a different type for what is served here.
		w.Header().Set("X-Content-Type-Options", "nosniff")
		switch {
		case path == "/":
			if opts.AllowFraming != "*" {
				if w.Header().Get("Content-Security-Policy") == "" {
					w.Header().Set("Content-Security-Policy", strings.TrimSpace("frame-ancestors 'self' "+opts.AllowFraming))
				}
				if opts.AllowFraming == "" {
					w.Header().Set("X-Frame-Options", "SAMEORIGIN")
				}
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(opts.page(mount)))
		case path == "/openapi.json" && opts.Spec != nil:
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			document := opts.Spec
			if opts.Audience != nil {
				filtered, err := FilterSpec(opts.Spec, opts.Audience(r))
				if err != nil {
					http.Error(w, "Kagger: the document could not be filtered", http.StatusInternalServerError)
					return
				}
				// Different visitors get different documents: no shared cache may mix them up.
				w.Header().Set("Cache-Control", "private, no-store")
				document = filtered
			}
			_, _ = w.Write(document)
		case assetTypes[path] != "" && opts.AssetsURL == "":
			asset, err := assetCache.get(opts.Assets, path[1:], acceptsGzip(r.Header.Get("Accept-Encoding")))
			if err != nil && (path == "/kagger-khmer.css" || path == "/kagger.svg") {
				// Optional: without it, Khmer text is shown in a system font.
				http.NotFound(w, r)
				return
			}
			if err != nil {
				http.Error(w, "Kagger: "+path[1:]+" is missing from Options.Assets", http.StatusInternalServerError)
				return
			}
			w.Header().Set("Content-Type", assetTypes[path])
			// Revalidated on every visit: an upgrade shows at once, an unchanged bundle costs a 304.
			w.Header().Set("Cache-Control", "public, max-age=0, must-revalidate")
			w.Header().Set("ETag", asset.etag)
			w.Header().Set("Vary", "Accept-Encoding")
			for _, tag := range strings.Split(r.Header.Get("If-None-Match"), ",") {
				if strings.TrimSpace(tag) == asset.etag {
					w.WriteHeader(http.StatusNotModified)
					return
				}
			}
			if asset.gzipped {
				w.Header().Set("Content-Encoding", "gzip")
			}
			w.Header().Set("Content-Length", strconv.Itoa(len(asset.body)))
			if r.Method != http.MethodHead {
				_, _ = w.Write(asset.body)
			}
		default:
			http.NotFound(w, r)
		}
	})
}

// variant is an asset ready to send, compressed once and kept.
type variant struct {
	body    []byte
	etag    string
	gzipped bool
}

type variantCache struct {
	mu    sync.Mutex
	items map[string]variant
}

var assetCache = variantCache{items: map[string]variant{}}

func (c *variantCache) get(files fs.FS, name string, gzipped bool) (variant, error) {
	data, err := fs.ReadFile(files, name)
	if err != nil {
		return variant{}, err
	}
	sum := sha1.Sum(data)
	key := hex.EncodeToString(sum[:10])
	if gzipped {
		key += "-gzip"
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if found, ok := c.items[key]; ok {
		return found, nil
	}
	out := variant{body: data, etag: `"` + key + `"`, gzipped: gzipped}
	if gzipped {
		var buffer bytes.Buffer
		writer, _ := gzip.NewWriterLevel(&buffer, gzip.BestCompression)
		_, _ = writer.Write(data)
		_ = writer.Close()
		out.body = buffer.Bytes()
	}
	c.items[key] = out
	return out, nil
}

// acceptsGzip reports whether an Accept-Encoding header allows gzip (and does not rule it out with q=0).
func acceptsGzip(header string) bool {
	for _, part := range strings.Split(header, ",") {
		fields := strings.Split(strings.TrimSpace(part), ";")
		if !strings.EqualFold(strings.TrimSpace(fields[0]), "gzip") {
			continue
		}
		for _, parameter := range fields[1:] {
			parameter = strings.ReplaceAll(strings.TrimSpace(parameter), " ", "")
			if value, ok := strings.CutPrefix(strings.ToLower(parameter), "q="); ok {
				if q, err := strconv.ParseFloat(value, 64); err == nil && q == 0 {
					return false
				}
			}
		}
		return true
	}
	return false
}

func (o Options) validate() error {
	if o.SpecURL == "" && o.Spec == nil && o.Extra["specs"] == nil {
		return errors.New("kagger: set Options.SpecURL (where the OpenAPI document is served) or Options.Spec (the document itself)")
	}
	if o.Spec != nil && !json.Valid(o.Spec) {
		return errors.New("kagger: Options.Spec must be a JSON document")
	}
	if o.Assets == nil && o.AssetsURL == "" {
		return errors.New("kagger: set Options.Assets (an fs.FS holding kagger.js and kagger.css) or Options.AssetsURL")
	}
	return nil
}

// perTheme is one value for both themes, or a {light, dark} pair when a dark variant is set.
func perTheme(light, dark string) any {
	if dark == "" {
		return light
	}
	return map[string]string{"light": light, "dark": dark}
}

func (o Options) mountOptions(mount string) map[string]any {
	m := map[string]any{}
	for k, v := range o.Extra {
		m[k] = v
	}
	set := func(key, value string) {
		if value != "" {
			m[key] = value
		}
	}
	if o.Spec != nil {
		m["url"] = mount + "/openapi.json"
	} else {
		set("url", o.SpecURL)
	}
	set("title", o.Title)
	set("logoLayout", o.LogoLayout)
	set("theme", o.Theme)
	set("defaultServer", o.DefaultServer)
	if o.Logo != "" {
		m["logo"] = perTheme(o.Logo, o.LogoDark)
	}
	if o.AccentColor != "" {
		m["accentColor"] = perTheme(o.AccentColor, o.AccentColorDark)
	}
	if o.ReadOnly {
		m["tryIt"] = false
	}
	if o.HideSchemas {
		m["schemas"] = false
	}
	if o.NoPersist {
		m["persist"] = false
	}
	return m
}

func (o Options) page(mount string) string {
	// The options go into an attribute, HTML-escaped below.
	options, _ := json.Marshal(o.mountOptions(mount))
	assets := mount
	if o.AssetsURL != "" {
		assets = strings.TrimRight(o.AssetsURL, "/")
	}
	title := o.PageTitle
	if title == "" {
		title = "API reference"
	}
	return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>` + html.EscapeString(title) + `</title>
    <link rel="icon" href="` + html.EscapeString(assets) + `/kagger.svg" />
    <link rel="stylesheet" href="` + html.EscapeString(assets) + `/kagger.css" />
  </head>
  <body>
    <!-- The options ride on the element, so the page has no inline script for a Content-Security-Policy to refuse. -->
    <div id="kagger" data-kagger="` + html.EscapeString(string(options)) + `"></div>
    <script src="` + html.EscapeString(assets) + `/kagger.js"></script>
  </body>
</html>
`
}
