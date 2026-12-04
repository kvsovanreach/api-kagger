# Kagger for Rails, Sinatra and other Rack applications

Serves the [Kagger](https://github.com/kvsovanreach/api-kagger) API reference from any Rack
application. It uses only Ruby's standard library.

```ruby
# Rails: config/routes.rb
mount Kagger::App.new(url: "/openapi.json", title: "Acme API") => "/docs"
```

```ruby
# Sinatra or plain Rack: config.ru
require "kagger"
map("/docs") { run Kagger::App.new(url: "/openapi.json") }
run MyApp
```

## Options

| Option | What it does |
| --- | --- |
| `url:` | Where your OpenAPI document is served. |
| `spec:` | Or the document itself, served at `<mount>/openapi.json`: a Hash, JSON or YAML text, or a callable taking the Rack env (for a document that depends on who is asking). |
| `guard:` | A callable taking the Rack env, run before the page and the document are served. Return `nil` or `true` to allow, `false` for a 403, or a Rack response (a redirect to your sign-in, say). |
| `page_title:` | The page's `<title>`. |
| `assets_url:` | Load the bundle from this URL instead of the copies in the gem. |

Every other option is passed to Kagger, with Ruby names turned into its own (`accent_color:` →
`accentColor`), at every level: `title:`, `logo:`, `theme:`, `try_it:`, `nav_labels:`, `persist:`,
`locale:`, `login: { issuer:, client_id: }`, and the rest of the options in the main README.

```ruby
mount Kagger::App.new(
  spec: ->(env) { ApiDocs.for(env["warden"].user) },
  guard: ->(env) { env["warden"].authenticated? || [302, { "location" => "/login" }, []] },
  title: "Admin API", accent_color: "#b4232c", nav_labels: "both"
) => "/admin/docs"
```

In Rails you can also put the mount inside `authenticate` or a routing constraint, as for any
other mounted application.

The bundle is sent gzipped with an `ETag`, so repeat visits cost a `304`; every response carries
`X-Content-Type-Options: nosniff`; and the page has no inline script, so it works under a strict
Content-Security-Policy. To withhold endpoints from some visitors, filter the document you return
from `spec:` (`kagger filter` from the main package prints a filtered copy).

## Install

The gem is not on RubyGems yet. From a checkout of the repository:

```sh
npm install && npm run build      # builds the bundle and copies it into adapters/ruby/lib/kagger/assets
```

```ruby
# Gemfile
gem "kagger", path: "../api-kagger/adapters/ruby"
```

## Tests

```sh
ruby test/kagger_test.rb          # plain Ruby, no gems
```
