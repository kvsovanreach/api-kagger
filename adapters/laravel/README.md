# Kagger for Laravel

Serves the Kagger API reference from a Laravel 10, 11 or 12 application. The service provider is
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

## Status

This adapter is checked for syntax and its page builder is tested in CI, but it has not been run
inside a Laravel application yet. Please report anything that does not work.
