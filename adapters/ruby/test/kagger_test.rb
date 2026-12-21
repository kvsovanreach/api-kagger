# frozen_string_literal: true

# Plain Ruby, no gems: ruby test/kagger_test.rb
require "json"
require "tmpdir"
require "zlib"
require "stringio"
require_relative "../lib/kagger"

$failed = 0
def check(name, ok, detail = "")
  $failed += 1 unless ok
  puts "#{ok ? "PASS" : "FAIL"}  #{name}#{ok || detail.to_s.empty? ? "" : "  (#{detail})"}"
end

def get(app, path, script_name: "/docs", method: "GET", **headers)
  env = { "REQUEST_METHOD" => method, "SCRIPT_NAME" => script_name, "PATH_INFO" => path }
  headers.each { |key, value| env["HTTP_#{key.to_s.upcase}"] = value }
  status, response_headers, body = app.call(env)
  [status, response_headers, body.join]
end

def options_of(html)
  found = html.match(/<div id="kagger" data-kagger="([^"]*)"><\/div>/)
  raise "the page has no data-kagger element" unless found

  JSON.parse(found[1].gsub("&quot;", '"').gsub("&#39;", "'").gsub("&lt;", "<").gsub("&gt;", ">").gsub("&amp;", "&"))
end

Dir.mktmpdir do |assets|
  File.binwrite(File.join(assets, "kagger.js"), 'console.log("kagger");' * 2000)
  File.write(File.join(assets, "kagger.css"), ".kagger{}")
  File.write(File.join(assets, "kagger.svg"), "<svg/>")

  app = Kagger::App.new(url: "/openapi.json", title: "Acme </script><b>", page_title: "Acme <API>", accent_color: { light: "#b4232c", dark: nil }, try_it: false, nav_labels: "both", assets_dir: assets)
  status, headers, html = get(app, "/")
  options = options_of(html)
  check "serves the page", status == 200 && headers["content-type"].start_with?("text/html") && headers["x-content-type-options"] == "nosniff"
  check "option names become Kagger's, and nil values are dropped", options == { "title" => "Acme </script><b>", "accentColor" => { "light" => "#b4232c" }, "tryIt" => false, "navLabels" => "both", "url" => "/openapi.json" }, options.inspect
  check "the page has no inline script, and a value that looks like markup stays a value", html.scan("<script").length == 1 && !html.include?("</script><b>") && !html.include?("Kagger.mount")
  check "the title is escaped and the bundle is linked under the mount point", html.include?("<title>Acme &lt;API&gt;</title>") && html.include?('src="/docs/kagger.js"') && html.include?('rel="icon" href="/docs/kagger.svg"')
  check "a trailing slash and an empty path both reach the page", get(app, "")[0] == 200 && get(app, "//")[0] == 200
  check "mounted at the root, links start at /", get(app, "/", script_name: "")[2].include?('src="/kagger.js"')

  check "only the same origin may frame the docs by default", headers["content-security-policy"] == "frame-ancestors 'self'" && headers["x-frame-options"] == "SAMEORIGIN"
  portal = get(Kagger::App.new(url: "/x", allow_framing: "https://portal.example.com", assets_dir: assets), "/")[1]
  open_to_all = get(Kagger::App.new(url: "/x", allow_framing: true, assets_dir: assets), "/")[1]
  check "allow_framing names who else may, or lifts the restriction", portal["content-security-policy"] == "frame-ancestors 'self' https://portal.example.com" && portal["x-frame-options"].nil? && open_to_all["content-security-policy"].nil?

  status, headers, plain = get(app, "/kagger.js")
  check "serves the bundle", status == 200 && headers["content-type"].start_with?("text/javascript") && headers["content-encoding"].nil?
  status, gzip_headers, packed = get(app, "/kagger.js", accept_encoding: "br;q=0, gzip")
  unpacked = Zlib::GzipReader.new(StringIO.new(packed)).read
  check "gzips it for clients that accept it", status == 200 && gzip_headers["content-encoding"] == "gzip" && packed.bytesize < plain.bytesize / 10 && unpacked == plain && gzip_headers["etag"] != headers["etag"] && gzip_headers["vary"] == "Accept-Encoding"
  status, _, body = get(app, "/kagger.js", accept_encoding: "gzip", if_none_match: gzip_headers["etag"])
  check "answers an unchanged asset with 304", status == 304 && body.empty?
  check "respects gzip;q=0", get(app, "/kagger.js", accept_encoding: "gzip;q=0")[1]["content-encoding"].nil?
  check "the optional Khmer stylesheet is a 404 when absent, not an error", get(app, "/kagger-khmer.css")[0] == 404
  check "other paths and methods are refused", get(app, "/../../etc/passwd")[0] == 404 && get(app, "/openapi.json")[0] == 404 && get(app, "/", method: "POST")[0] == 405
  check "HEAD has no body", get(app, "/", method: "HEAD")[2].empty?

  guard = lambda do |env|
    user = env["HTTP_X_USER"]
    next [302, { "location" => "/login" }, []] if user.nil?

    user != "blocked"
  end
  own = Kagger::App.new(spec: ->(env) { { openapi: "3.0.3", info: { title: env["HTTP_X_USER"], version: "1" }, paths: {} } }, guard: guard, assets_dir: assets)
  status, _, html = get(own, "/", script_name: "/admin/docs", x_user: "ada")
  check "a spec of your own is served under the mount point", status == 200 && options_of(html)["url"] == "/admin/docs/openapi.json"
  status, headers, body = get(own, "/openapi.json", x_user: "ada")
  check "the document can depend on who is asking, and is not cached", JSON.parse(body)["info"]["title"] == "ada" && headers["cache-control"] == "private, no-store"
  check "the guard can redirect, or refuse", get(own, "/")[0] == 302 && get(own, "/")[1]["location"] == "/login" && get(own, "/openapi.json", x_user: "blocked")[0] == 403
  check "the bundle is not behind the guard", get(own, "/kagger.js")[0] == 200

  external = Kagger::App.new(url: "https://specs.example/acme.yaml", assets_url: "https://cdn.example/kagger/")
  check "an external bundle is linked and not served", get(external, "/")[2].include?('src="https://cdn.example/kagger/kagger.js"') && get(external, "/kagger.js")[0] == 404
  refused = begin
    Kagger::App.new(title: "x")
    ""
  rescue ArgumentError => e
    e.message
  end
  check "needs url: or spec:, and says so", refused.include?("pass url:")
end

exit($failed.zero? ? 0 : 1)
