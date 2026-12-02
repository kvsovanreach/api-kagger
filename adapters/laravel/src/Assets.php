<?php

namespace Kagger\Laravel;

/**
 * Serves the bundle well: gzipped for clients that accept it, and with a
 * validator so a repeat visit is answered with 304 and no body. Kept free of
 * framework code so it can be tested on its own.
 */
final class Assets
{
    /** @var array<string, array{0: string, 1: string}> Body and ETag, by file and encoding. */
    private static array $variants = [];

    /**
     * @return array{0: int, 1: string, 2: array<string, string>} Status, body and headers.
     */
    public static function respond(string $file, string $contentType, string $acceptEncoding = '', string $ifNoneMatch = ''): array
    {
        $gzip = function_exists('gzencode') && self::acceptsGzip($acceptEncoding);
        $key = $file.($gzip ? ':gzip' : '');
        if (! isset(self::$variants[$key])) {
            $raw = (string) file_get_contents($file);
            $etag = '"'.substr(sha1($raw), 0, 20).($gzip ? '-gzip' : '').'"';
            self::$variants[$key] = [$gzip ? (string) gzencode($raw, 9) : $raw, $etag];
        }
        [$body, $etag] = self::$variants[$key];
        $headers = [
            'Content-Type' => $contentType,
            // Revalidated on every visit: an upgrade shows at once, an unchanged bundle costs a 304.
            'Cache-Control' => 'public, max-age=0, must-revalidate',
            'ETag' => $etag,
            'Vary' => 'Accept-Encoding',
            'X-Content-Type-Options' => 'nosniff',
        ];
        if (in_array($etag, array_map('trim', explode(',', $ifNoneMatch)), true)) {
            return [304, '', $headers];
        }
        if ($gzip) {
            $headers['Content-Encoding'] = 'gzip';
        }

        return [200, $body, $headers];
    }

    /** Whether an Accept-Encoding header allows gzip, and does not rule it out with q=0. */
    public static function acceptsGzip(string $header): bool
    {
        foreach (explode(',', $header) as $part) {
            $fields = array_map('trim', explode(';', $part));
            if (strcasecmp($fields[0], 'gzip') !== 0) {
                continue;
            }
            foreach (array_slice($fields, 1) as $parameter) {
                if (preg_match('/^q\s*=\s*([0-9.]+)$/i', $parameter, $match) && (float) $match[1] === 0.0) {
                    return false;
                }
            }

            return true;
        }

        return false;
    }
}
