"""Shared by the adapter tests: read back what a page will mount Kagger with."""
import json
import re
from html import unescape


def options_of(html: str) -> dict:
    """The options on the page's ``data-kagger`` attribute, as the browser will read them."""
    found = re.search(r'<div id="kagger" data-kagger="([^"]*)"></div>', html)
    assert found, "the page has no data-kagger element"
    return json.loads(unescape(found.group(1)))


def assert_no_inline_script(html: str) -> None:
    """A strict Content-Security-Policy refuses inline scripts, so the page must have none."""
    assert re.findall(r"<script(?![^>]*\bsrc=)[^>]*>", html) == []
