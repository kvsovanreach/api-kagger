<?php

// A dependency-free check of the page builder: `php tests/page_test.php`.

require __DIR__.'/../src/Page.php';

use Kagger\Laravel\Page;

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

$check('mounts with the spec URL', str_contains($html, '"url":"/docs/api.json"'));
$check('links the assets without a doubled slash', str_contains($html, 'src="/docs/kagger.js"') && str_contains($html, 'href="/docs/kagger.css"'));
$check('escapes the page title', str_contains($html, '<title>Acme &lt;API&gt;</title>'));
$check('an option cannot close the script element', ! str_contains($html, '</script><b>') && str_contains($html, '</script>'));
$check('passes options through and drops nulls', str_contains($html, '"tryIt":false') && str_contains($html, '"accentColor":"#e11d48"') && ! str_contains($html, '"logo"'));
$check('an empty option list still renders an object', str_contains(Page::render('/s', '/a', 't'), "Kagger.mount('#kagger', {\"url\":\"/s\"});"));

exit($failed ? 1 : 0);
