<?php

// A dependency-free check of the page builder: `php tests/page_test.php`.

require __DIR__.'/../src/Page.php';
require __DIR__.'/../src/Assets.php';
require __DIR__.'/../src/Standalone.php';

use Kagger\Laravel\Assets;
use Kagger\Laravel\Page;
use Kagger\Laravel\Standalone;

$failed = 0;
$check = function (string $name, bool $ok) use (&$failed): void {
    echo ($ok ? 'PASS' : 'FAIL')."  {$name}\n";
    $failed += $ok ? 0 : 1;
};

$html = Page::render('/docs/api.json', '/docs/', 'Acme <API>', [
    'title' => 'Acme </script><b>',
    'tryIt' => false,
    'logo' => null,
    'accentColor' => '#e11d48',
]);

preg_match('/<div id="kagger" data-kagger="([^"]*)"><\/div>/', $html, $found);
$options = json_decode(html_entity_decode($found[1] ?? '', ENT_QUOTES, 'UTF-8'), true);
$check('mounts with the spec URL', ($options['url'] ?? null) === '/docs/api.json');
$check('the page has no inline script', substr_count($html, '<script') === 1 && ! str_contains($html, 'Kagger.mount'));
$check('the page links an icon', str_contains($html, 'rel="icon" href="/docs/kagger.svg"'));
$check('links the assets without a doubled slash', str_contains($html, 'src="/docs/kagger.js"') && str_contains($html, 'href="/docs/kagger.css"'));
$check('escapes the page title', str_contains($html, '<title>Acme &lt;API&gt;</title>'));
$check('an option that looks like markup stays a value', ! str_contains($html, '</script><b>') && $options['title'] === 'Acme </script><b>');
$check('passes options through and drops nulls', $options['tryIt'] === false && $options['accentColor'] === '#e11d48' && ! array_key_exists('logo', $options));
$check('an empty option list still renders an object', str_contains(Page::render('/s', '/a', 't'), 'data-kagger="{&quot;url&quot;:&quot;/s&quot;}"'));

$file = tempnam(sys_get_temp_dir(), 'kagger');
file_put_contents($file, str_repeat('console.log("kagger");', 2000));
[$status, $plain, $headers] = Assets::respond($file, 'text/javascript');
$check('an asset is sent as it is to clients that do not accept gzip', $status === 200 && ! isset($headers['Content-Encoding']) && $headers['X-Content-Type-Options'] === 'nosniff');
[$status, $packed, $gzipHeaders] = Assets::respond($file, 'text/javascript', 'br;q=1, gzip');
$check('an asset is gzipped for clients that accept it', $status === 200 && $gzipHeaders['Content-Encoding'] === 'gzip' && strlen($packed) < strlen($plain) / 10 && gzdecode($packed) === $plain && $gzipHeaders['ETag'] !== $headers['ETag']);
[$status, $body] = Assets::respond($file, 'text/javascript', 'gzip', $gzipHeaders['ETag']);
$check('an unchanged asset is answered with 304', $status === 304 && $body === '');
$check('gzip;q=0 is respected', ! Assets::acceptsGzip('gzip;q=0, br') && Assets::acceptsGzip('deflate, GZIP;q=0.5') && ! Assets::acceptsGzip('identity'));
unlink($file);

// Without a framework.
$dir = sys_get_temp_dir().'/kagger-standalone-'.getmypid();
mkdir($dir);
file_put_contents($dir.'/kagger.js', str_repeat('console.log("kagger");', 2000));
file_put_contents($dir.'/kagger.css', '.kagger{}');
$config = ['base_path' => '/docs/', 'spec_url' => '/openapi.json', 'page_title' => 'Plain <PHP>', 'assets_dir' => $dir, 'options' => ['title' => 'Acme', 'tryIt' => false]];
[$status, $body, $headers] = Standalone::respond('/docs?x=1', $config);
preg_match('/data-kagger="([^"]*)"/', $body, $found);
$mounted = json_decode(html_entity_decode($found[1] ?? '', ENT_QUOTES, 'UTF-8'), true);
$check('standalone: serves the page at the base path', $status === 200 && $mounted === ['title' => 'Acme', 'tryIt' => false, 'url' => '/openapi.json'] && str_contains($body, 'src="/docs/kagger.js"') && str_contains($body, '<title>Plain &lt;PHP&gt;</title>') && $headers['X-Content-Type-Options'] === 'nosniff');
[$status, $body, $headers] = Standalone::respond('/docs/kagger.js', $config, ['accept-encoding' => 'gzip']);
$check('standalone: serves the bundle, compressed', $status === 200 && $headers['Content-Encoding'] === 'gzip' && str_starts_with($headers['Content-Type'], 'text/javascript') && str_contains((string) gzdecode($body), 'kagger'));
$check('standalone: revalidates', Standalone::respond('/docs/kagger.js', $config, ['Accept-Encoding' => 'gzip', 'If-None-Match' => $headers['ETag']])[0] === 304);
$check('standalone: nothing else is served', Standalone::respond('/docs/../../etc/passwd', $config)[0] === 404 && Standalone::respond('/docs/kagger.js.bak', $config)[0] === 404 && Standalone::respond('/other', $config)[0] === 404 && Standalone::respond('/docs/kagger-khmer.css', $config)[0] === 404);
$check('standalone: an external bundle is linked and not served', str_contains(Standalone::respond('/', ['assets_url' => 'https://cdn.example/kagger/'])[1], 'src="https://cdn.example/kagger/kagger.js"') && Standalone::respond('/kagger.js', ['assets_url' => 'https://cdn.example/kagger/'])[0] === 404);
array_map('unlink', glob($dir.'/*'));
rmdir($dir);

exit($failed ? 1 : 0);
