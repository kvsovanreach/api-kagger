# Kagger for Go

A plain `http.Handler`, so it works with `net/http`, chi and gorilla/mux directly, and with gin
(`gin.WrapH`) and echo (`echo.WrapHandler`) through their wrappers.

```go
import kagger "github.com/kvsovanreach/api-kagger/adapters/go"

//go:embed kagger.js kagger.css kagger-khmer.css
var assets embed.FS

mux.Handle("/docs/", http.StripPrefix("/docs", kagger.Handler(kagger.Options{
	SpecURL: "/openapi.json",
	Assets:  assets,
	Title:   "Acme API",
})))
```

With gin: `r.GET("/docs/*any", gin.WrapH(http.StripPrefix("/docs", kagger.Handler(opts))))`.

## Assets

Go modules are fetched from source, so the built bundle is not included. Build Kagger
(`npm install && npm run build` in the repository), copy `dist/lib/kagger.js`,
`dist/lib/kagger.css` and `dist/lib/kagger-khmer.css` (the Khmer glyphs; leave it out and Khmer
text uses a system font) next to your code, and embed them as above. Or set `AssetsURL` to load them
from wherever you host them.

## Options

`SpecURL` or `Spec` (the JSON document, served at `<mount>/openapi.json`), `Assets` or `AssetsURL`,
then `PageTitle`, `Title`, `Logo`, `LogoDark`, `LogoLayout`, `AccentColor`, `AccentColorDark`,
`Theme`, `DefaultServer`, `ReadOnly`, `HideSchemas` and `NoPersist`. Anything else goes in `Extra`
by its JavaScript name, for example `Extra: map[string]any{"lint": true}`.

The bundle is sent gzipped, with an `ETag`, so repeat visits cost a `304`, and every response carries
`X-Content-Type-Options: nosniff`.

Set `Audience` to a function of the request to serve each visitor a document without the
operations they may not see (`x-internal`, `x-kagger-roles`), along with the schemas only those
used. `kagger.FilterSpec(document, kagger.Audience{Roles: …})` does the same anywhere else.

`Handler` panics at start-up when the options cannot work (no spec, no assets, or a `Spec` that is
not JSON).
