# Kagger for Laravel

Serves the Kagger API reference from a Laravel 10, 11, 12 or 13 application. The service provider is
discovered automatically; by default the page is at `/docs` and reads your OpenAPI document from
`/docs/api.json`.

```sh
php artisan vendor:publish --tag=kagger-config
```

```php
// config/kagger.php
return [
    'path' => 'docs',
    'spec_url' => '/docs/api.json',      // where l5-swagger, Scramble, Scribe… publish the document
    'middleware' => ['web', 'auth'],      // optional: keep the docs private
    'options' => [
        'title' => 'Acme API',
        'logo' => '/logo.svg',
        'logoLayout' => 'cobrand',
        'accentColor' => '#e11d48',
        'tryIt' => true,
    ],
];
```

`options` are passed to `Kagger.mount()` as they are, so every option in the main README works by
its JavaScript name. `KAGGER_ENABLED=false` switches the routes off.

## Without Laravel

The same package works in plain PHP, Slim, Symfony or anything that can send a URL prefix to a
script. `Standalone::serve()` answers the page and the bundle:

```php
// docs/index.php, with the web server routing /docs and /docs/* to it
require __DIR__.'/../vendor/autoload.php';

Kagger\Laravel\Standalone::serve([
    'base_path' => '/docs',
    'spec_url' => '/openapi.json',
    'page_title' => 'Acme API reference',
    'options' => ['title' => 'Acme API', 'tryIt' => false],   // Kagger options, by their JavaScript names
]);
```

Protect it the way you protect any other script: check the session before calling `serve()`.
`Standalone::respond($path, $config, $headers)` returns `[status, body, headers]` instead of
sending them, for frameworks that want a response object.

## Install

The package is not on Packagist yet. From a checkout of the repository:

```sh
npm install && npm run build   # builds the bundle and copies it into adapters/laravel/resources/dist
```

Then require the package from that path in your application's `composer.json`:

```json
"repositories": [{ "type": "path", "url": "../api-kagger/adapters/laravel" }],
"require": { "kvsovanreach/kagger-laravel": "*" }
```

The bundle is sent gzipped, with an `ETag`, so repeat visits cost a `304`, and every response carries
`X-Content-Type-Options: nosniff`. The package serves three files: `kagger.js`,
`kagger.css` and `kagger-khmer.css` (the Khmer glyphs, fetched only by pages that show Khmer text).

## Status

Tested by installing it into a fresh Laravel 13 application and requesting the page, both assets, a
custom path and the disabled state. Older Laravel versions are declared compatible but were not run.
