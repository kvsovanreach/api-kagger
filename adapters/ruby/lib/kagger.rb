# frozen_string_literal: true

require "digest"
require "json"
require "zlib"
require "stringio"

# Serves the Kagger API reference from any Rack application: Rails, Sinatra, Hanami, Roda.
#
#   # Rails, config/routes.rb
#   mount Kagger::App.new(url: "/openapi.json", title: "Acme API") => "/docs"
#
#   # Sinatra or plain Rack, config.ru
#   map("/docs") { run Kagger::App.new(url: "/openapi.json") }
#
# It needs nothing but Ruby's standard library, not even the rack gem.
module Kagger
  VERSION = "0.2.2"

  ASSETS = {
    "kagger.js" => "text/javascript; charset=utf-8",
    "kagger.css" => "text/css; charset=utf-8",
    # The Khmer glyphs of the typeface; the page asks for it only when it shows Khmer text.
    "kagger-khmer.css" => "text/css; charset=utf-8",
    # The mark, used as the page's icon.
    "kagger.svg" => "image/svg+xml"
  }.freeze
  SECURITY_HEADERS = { "x-content-type-options" => "nosniff" }.freeze
  ESCAPES = { "&" => "&amp;", "<" => "&lt;", ">" => "&gt;", '"' => "&quot;", "'" => "&#39;" }.freeze

  def self.escape(text)
    text.to_s.gsub(/[&<>"']/, ESCAPES)
  end

  # Ruby's option names (`accent_color`) become Kagger's (`accentColor`), at every level.
  def self.camelize(value)
    case value
    when Hash then value.each_with_object({}) { |(key, item), out| out[key.to_s.gsub(/_([a-z])/) { Regexp.last_match(1).upcase }] = camelize(item) unless item.nil? }
    when Array then value.map { |item| camelize(item) }
    else value
    end
  end

  # The HTML page that loads Kagger. The options ride on the element as an attribute, so the
  # page has no inline script for a Content-Security-Policy to refuse.
  def self.render_html(options, assets_url:, page_title: "API reference")
    assets = escape(assets_url.to_s.sub(%r{/+\z}, ""))
    <<~HTML
      <!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>#{escape(page_title)}</title>
          <link rel="icon" href="#{assets}/kagger.svg" />
          <link rel="stylesheet" href="#{assets}/kagger.css" />
        </head>
        <body>
          <div id="kagger" data-kagger="#{escape(JSON.generate(camelize(options)))}"></div>
          <script src="#{assets}/kagger.js"></script>
        </body>
      </html>
    HTML
  end

  # A Rack application. Options:
  #
  #   url:         where your OpenAPI document is served
  #   spec:        or the document itself: a Hash, JSON/YAML text, or a callable taking the Rack env.
  #                It is served at <mount>/openapi.json.
  #   guard:       a callable taking the Rack env, run before the page and the document are served.
  #                Return nil or true to allow, false for a 403, or a Rack response to send instead.
  #   page_title:  the page's <title>
  #   assets_url:  load the bundle from this URL instead of the copies in the gem
  #   assets_dir:  where the bundle is on disk (defaults to the gem's own copy)
  #   allow_framing: origins that may show the docs in a frame ("https://portal.example.com"), or true
  #                for no restriction. By default only pages on the same origin may.
  #
  # Every other option is passed to Kagger: title:, theme:, accent_color:, try_it:, login:, …
  class App
    def initialize(url: nil, spec: nil, guard: nil, page_title: "API reference", assets_url: nil, assets_dir: nil, allow_framing: false, **options)
      raise ArgumentError, "Kagger: pass url: (where your OpenAPI document is served) or spec: (the document itself)." if url.nil? && spec.nil? && options[:specs].nil?

      @url = url
      @spec = spec
      @guard = guard
      @allow_framing = allow_framing
      @page_title = page_title
      @assets_url = assets_url
      @assets_dir = assets_dir || File.expand_path("kagger/assets", __dir__)
      @options = options
      @variants = {}
      @lock = Mutex.new
    end

    def call(env)
      return respond(405, "text/plain; charset=utf-8", "Method not allowed", "allow" => "GET, HEAD") unless %w[GET HEAD].include?(env["REQUEST_METHOD"])

      mount = env["SCRIPT_NAME"].to_s.sub(%r{/+\z}, "")
      path = "/#{env["PATH_INFO"].to_s.gsub(%r{\A/+|/+\z}, "")}"
      status, headers, body =
        if path == "/" then guarded(env) { page(mount) }
        elsif path == "/openapi.json" && !@spec.nil? then guarded(env) { document(env) }
        elsif @assets_url.nil? && ASSETS.key?(path[1..]) then asset(path[1..], env)
        else respond(404, "text/plain; charset=utf-8", "Not found")
        end
      [status, headers, env["REQUEST_METHOD"] == "HEAD" ? [] : body]
    end

    private

    def respond(status, type, body, extra = {})
      [status, { "content-type" => type, "content-length" => body.bytesize.to_s }.merge(SECURITY_HEADERS).merge(extra), [body]]
    end

    def guarded(env)
      verdict = @guard&.call(env)
      return respond(403, "text/plain; charset=utf-8", "Forbidden") if verdict == false
      return verdict if verdict.is_a?(Array)

      yield
    end

    def page(mount)
      url = @spec.nil? ? @url : "#{mount}/openapi.json"
      options = @options.merge(url: url)
      respond(200, "text/html; charset=utf-8", Kagger.render_html(options, assets_url: @assets_url || (mount.empty? ? "/" : mount), page_title: @page_title), framing_headers)
    end

    # Only pages on the same origin may show the docs in a frame, unless told otherwise: the
    # console sends requests with the visitor's credentials, so another site must not frame it.
    def framing_headers
      return {} if @allow_framing == true

      headers = { "content-security-policy" => "frame-ancestors 'self'#{" #{@allow_framing}" if @allow_framing.is_a?(String)}" }
      headers["x-frame-options"] = "SAMEORIGIN" unless @allow_framing
      headers
    end

    def document(env)
      value = @spec.respond_to?(:call) ? @spec.call(env) : @spec
      text = value.is_a?(String) ? value : JSON.generate(value)
      # It may differ from one visitor to the next, so no shared cache may keep it.
      respond(200, "application/json; charset=utf-8", text, "cache-control" => "private, no-store")
    end

    # The bundle, gzipped once for clients that accept it, with a validator so a repeat visit costs a 304.
    def asset(name, env)
      gzip = accepts_gzip?(env["HTTP_ACCEPT_ENCODING"].to_s)
      body, etag = @lock.synchronize do
        @variants[[name, gzip]] ||= begin
          file = File.join(@assets_dir, name)
          return respond(name == "kagger.js" || name == "kagger.css" ? 500 : 404, "text/plain; charset=utf-8", "Kagger: #{name} is missing. Build Kagger so the bundle is copied into the gem, or pass assets_url:.") unless File.file?(file)

          raw = File.binread(file)
          [gzip ? gzipped(raw) : raw, %("#{Digest::SHA1.hexdigest(raw)[0, 20]}#{"-gzip" if gzip}")]
        end
      end
      headers = { "cache-control" => "public, max-age=0, must-revalidate", "etag" => etag, "vary" => "Accept-Encoding" }
      return [304, headers.merge(SECURITY_HEADERS), []] if env["HTTP_IF_NONE_MATCH"].to_s.split(",").map(&:strip).include?(etag)

      headers["content-encoding"] = "gzip" if gzip
      respond(200, ASSETS[name], body, headers)
    end

    def gzipped(raw)
      out = StringIO.new
      out.set_encoding("BINARY")
      writer = Zlib::GzipWriter.new(out, Zlib::BEST_COMPRESSION)
      writer.mtime = 1
      writer.write(raw)
      writer.close
      out.string
    end

    def accepts_gzip?(header)
      header.split(",").each do |part|
        name, *parameters = part.split(";").map(&:strip)
        next unless name.casecmp?("gzip")

        return parameters.none? { |parameter| parameter.delete(" ") =~ /\Aq=0(\.0+)?\z/i }
      end
      false
    end
  end
end
