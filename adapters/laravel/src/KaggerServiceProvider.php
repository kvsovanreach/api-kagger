<?php

namespace Kagger\Laravel;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;

class KaggerServiceProvider extends ServiceProvider
{
    private const ASSETS = [
        'kagger.js' => 'text/javascript; charset=utf-8',
        'kagger.css' => 'text/css; charset=utf-8',
        'kagger-khmer.css' => 'text/css; charset=utf-8',
        'kagger.svg' => 'image/svg+xml',
    ];

    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__.'/../config/kagger.php', 'kagger');
    }

    public function boot(): void
    {
        $this->publishes([__DIR__.'/../config/kagger.php' => config_path('kagger.php')], 'kagger-config');

        if (! config('kagger.enabled', true)) {
            return;
        }

        $path = trim((string) config('kagger.path', 'docs'), '/');
        $assetsUrl = config('kagger.assets_url');

        Route::middleware(config('kagger.middleware', []))->group(function () use ($path, $assetsUrl) {
            Route::get($path === '' ? '/' : $path, function (Request $request) use ($path, $assetsUrl) {
                // getBaseUrl() is the sub-directory the app is installed in, if any.
                $base = rtrim($request->getBaseUrl(), '/');
                $specUrl = (string) config('kagger.spec_url');

                return response(Page::render(
                    str_starts_with($specUrl, '/') ? $base.$specUrl : $specUrl,
                    $assetsUrl ?: ($base.'/'.$path),
                    config('kagger.page_title') ?: config('app.name', 'API').' reference',
                    (array) config('kagger.options', []),
                ))->header('Content-Type', 'text/html; charset=utf-8')->header('X-Content-Type-Options', 'nosniff');
            })->name('kagger');

            if (! $assetsUrl) {
                foreach (self::ASSETS as $name => $type) {
                    Route::get(($path === '' ? '' : $path.'/').$name, function (Request $request) use ($name, $type) {
                        $file = __DIR__.'/../resources/dist/'.$name;
                        abort_unless(is_file($file), 500, "Kagger: {$name} is missing. Build Kagger so the bundle is copied into the package, or set kagger.assets_url.");

                        [$status, $body, $headers] = Assets::respond($file, $type, (string) $request->header('Accept-Encoding'), (string) $request->header('If-None-Match'));

                        return response($body, $status, $headers);
                    });
                }
            }
        });
    }
}
