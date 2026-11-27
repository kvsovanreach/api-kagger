<?php

return [
    // Set to false to switch the reference off (for example outside local and staging).
    'enabled' => env('KAGGER_ENABLED', true),

    // Where the reference page is served.
    'path' => env('KAGGER_PATH', 'docs'),

    // Where your OpenAPI document is served (for example by l5-swagger, Scramble or Scribe).
    'spec_url' => env('KAGGER_SPEC_URL', '/docs/api.json'),

    // Middleware for the page and its assets, e.g. ['web', 'auth'] to keep it private.
    'middleware' => [],

    // The page's <title>. Null uses the application name.
    'page_title' => null,

    // Load kagger.js and kagger.css from this URL instead of the copies shipped with the package.
    'assets_url' => null,

    // Options passed to Kagger.mount(), by their JavaScript names. See the Kagger README.
    'options' => [
        // 'title' => 'Acme API',
        // 'logo' => '/logo.svg',
        // 'logoLayout' => 'cobrand',
        // 'accentColor' => '#e11d48',
        // 'theme' => 'auto',
        // 'tryIt' => true,
    ],
];
