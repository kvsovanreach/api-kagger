<?php

namespace Kagger\Laravel;

/**
 * Kagger without a framework: for plain PHP, Slim, Symfony or anything else
 * that can route a URL prefix to a script.
 *
 *     // docs/index.php, with the web server sending /docs/* to it
 *     require __DIR__.'/../vendor/autoload.php';
 *     Kagger\Laravel\Standalone::serve(['base_path' => '/docs', 'spec_url' => '/openapi.json', 'options' => ['title' => 'Acme API']]);
 */
final class Standalone
{
    private const ASSETS = [
        'kagger.js' => 'text/javascript; charset=utf-8',
        'kagger.css' => 'text/css; charset=utf-8',
        'kagger-khmer.css' => 'text/css; charset=utf-8',
        'kagger.svg' => 'image/svg+xml',
    ];

    /**
     * What to answer for a request, without sending it: for testing, or for
     * frameworks that want a response object.
     *
     * @param string               $path    The request path, e.g. "/docs/kagger.js".
     * @param array<string, mixed> $config  base_path, spec_url, page_title, assets_url, assets_dir, options.
     * @param array<string, string> $headers Request headers: Accept-Encoding and If-None-Match are read.
     * @return array{0: int, 1: string, 2: array<string, string>} Status, body and headers.
     */
    public static function respond(string $path, array $config, array $headers = []): array
    {
        $base = '/'.trim((string) ($config['base_path'] ?? ''), '/');
        $base = $base === '/' ? '' : $base;
        $path = '/'.trim(parse_url($path, PHP_URL_PATH) ?: '/', '/');
        if ($base !== '' && $path !== $base && ! str_starts_with($path, $base.'/')) {
            return self::notFound();
        }
        $rest = trim(substr($path, strlen($base)), '/');
        $assetsUrl = $config['assets_url'] ?? null;

        if ($rest === '') {
            $html = Page::render(
                (string) ($config['spec_url'] ?? '/openapi.json'),
                $assetsUrl ?: ($base === '' ? '/' : $base),
                (string) ($config['page_title'] ?? 'API reference'),
                (array) ($config['options'] ?? []),
            );

            return [200, $html, ['Content-Type' => 'text/html; charset=utf-8', 'X-Content-Type-Options' => 'nosniff']];
        }
        // Only the four names above are ever read from disk, so the path cannot wander.
        if (! $assetsUrl && isset(self::ASSETS[$rest])) {
            $file = rtrim((string) ($config['assets_dir'] ?? __DIR__.'/../resources/dist'), '/').'/'.$rest;
            if (! is_file($file)) {
                return self::notFound();
            }
            $lower = array_change_key_case($headers, CASE_LOWER);

            return Assets::respond($file, self::ASSETS[$rest], (string) ($lower['accept-encoding'] ?? ''), (string) ($lower['if-none-match'] ?? ''));
        }

        return self::notFound();
    }

    /** Answers the current request and ends the script's output. */
    public static function serve(array $config): void
    {
        [$status, $body, $headers] = self::respond(
            (string) ($_SERVER['REQUEST_URI'] ?? '/'),
            $config,
            ['Accept-Encoding' => (string) ($_SERVER['HTTP_ACCEPT_ENCODING'] ?? ''), 'If-None-Match' => (string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')],
        );
        http_response_code($status);
        foreach ($headers as $name => $value) {
            header("{$name}: {$value}");
        }
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'HEAD') {
            echo $body;
        }
    }

    /** @return array{0: int, 1: string, 2: array<string, string>} */
    private static function notFound(): array
    {
        return [404, 'Not found', ['Content-Type' => 'text/plain; charset=utf-8', 'X-Content-Type-Options' => 'nosniff']];
    }
}
