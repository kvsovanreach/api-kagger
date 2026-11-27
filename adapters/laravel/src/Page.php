<?php

namespace Kagger\Laravel;

/**
 * Builds the HTML page that loads Kagger. Kept free of framework code so it
 * can be tested (and reused) on its own.
 */
final class Page
{
    /**
     * @param string               $specUrl   Where the OpenAPI document is served.
     * @param string               $assetsUrl Base URL of kagger.js and kagger.css.
     * @param string               $pageTitle The page's <title>.
     * @param array<string, mixed> $options   Options for Kagger.mount(), by JavaScript name.
     */
    public static function render(string $specUrl, string $assetsUrl, string $pageTitle, array $options = []): string
    {
        $mount = array_filter($options, static fn ($value) => $value !== null);
        $mount['url'] = $specUrl;

        // JSON_HEX_TAG and friends keep a value from closing the <script> element.
        $json = json_encode(
            (object) $mount,
            JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
        );
        $assets = htmlspecialchars(rtrim($assetsUrl, '/'), ENT_QUOTES, 'UTF-8');
        $title = htmlspecialchars($pageTitle, ENT_QUOTES, 'UTF-8');

        return <<<HTML
        <!doctype html>
        <html lang="en">
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <title>{$title}</title>
            <link rel="stylesheet" href="{$assets}/kagger.css" />
          </head>
          <body>
            <div id="kagger"></div>
            <script src="{$assets}/kagger.js"></script>
            <script>Kagger.mount('#kagger', {$json});</script>
          </body>
        </html>

        HTML;
    }
}
