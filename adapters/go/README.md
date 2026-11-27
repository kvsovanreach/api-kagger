# Kagger for Go

A plain `http.Handler`, so it works with `net/http`, chi and gorilla/mux directly, and with gin
(`gin.WrapH`) and echo (`echo.WrapHandler`) through their wrappers.

```go
import kagger "github.com/kvsovanreach/api-kagger/adapters/go"

//go:embed kagger.js kagger.css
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
(`npm install && npm run build` in the repository), copy `dist/lib/kagger.js` and
`dist/lib/kagger.css` next to your code, and embed them as above. Or set `AssetsURL` to load them
from wherever you host them.

## Options

`SpecURL` or `Spec` (the JSON document, served at `<mount>/openapi.json`), `Assets` or `AssetsURL`,
then `PageTitle`, `Title`, `Logo`, `LogoDark`, `LogoLayout`, `AccentColor`, `AccentColorDark`,
`Theme`, `DefaultServer`, `ReadOnly`, `HideSchemas` and `NoPersist`. Anything else goes in `Extra`
by its JavaScript name, for example `Extra: map[string]any{"lint": true}`.

`Handler` panics at start-up when the options cannot work (no spec, no assets, or a `Spec` that is
not JSON).
