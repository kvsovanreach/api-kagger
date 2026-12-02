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

        // The options ride on the element as an attribute, so the page has no inline script
        // for a Content-Security-Policy to refuse.
        $json = htmlspecialchars(
            json_encode((object) $mount, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            ENT_QUOTES,
            'UTF-8'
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
            <link rel="icon" href="{$assets}/kagger.svg" />
            <link rel="stylesheet" href="{$assets}/kagger.css" />
          </head>
          <body>
            <div id="kagger" data-kagger="{$json}"></div>
            <script src="{$assets}/kagger.js"></script>
          </body>
        </html>

        HTML;
    }
}
