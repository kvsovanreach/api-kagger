using System.Collections.Concurrent;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace Kagger.AspNetCore;

/// <summary>Maps the Kagger API reference onto an endpoint route builder.</summary>
public static class KaggerEndpointExtensions
{
    private static readonly Dictionary<string, string> Assets = new()
    {
        ["kagger.js"] = "text/javascript; charset=utf-8",
        ["kagger.css"] = "text/css; charset=utf-8",
        // The Khmer glyphs of the typeface; the page asks for it only when it shows Khmer text.
        ["kagger-khmer.css"] = "text/css; charset=utf-8",
        // The mark, used as the page's icon.
        ["kagger.svg"] = "image/svg+xml",
    };

    /// <summary>
    /// Serves the reference page at <paramref name="pattern"/>, with its script and stylesheet beneath it.
    /// <code>app.MapKagger("/docs", o => o.Title = "Acme API");</code>
    /// </summary>
    public static IEndpointConventionBuilder MapKagger(this IEndpointRouteBuilder endpoints, string pattern = "/docs", Action<KaggerOptions>? configure = null)
    {
        var options = new KaggerOptions();
        configure?.Invoke(options);
        var path = "/" + pattern.Trim('/');
        var prefix = path == "/" ? string.Empty : path;
        var group = endpoints.MapGroup(string.Empty).ExcludeFromDescription();

        group.MapGet(path, (HttpContext context) =>
        {
            // PathBase is set when the app runs under a virtual directory or UsePathBase.
            var root = context.Request.PathBase.Value?.TrimEnd('/') ?? string.Empty;
            // Never let a browser guess a different type for what is served here.
            context.Response.Headers.XContentTypeOptions = "nosniff";
            return Results.Content(RenderPage(options, root, prefix), "text/html; charset=utf-8");
        });

        if (options.AssetsUrl is null)
        {
            foreach (var (name, contentType) in Assets)
            {
                group.MapGet($"{prefix}/{name}", (HttpContext context) =>
                {
                    var asset = AssetVariant(name, AcceptsGzip(context.Request.Headers.AcceptEncoding.ToString()));
                    if (asset is null)
                    {
                        return Results.Problem($"Kagger: {name} was not embedded. Build Kagger so the bundle is copied into the project, or set AssetsUrl.");
                    }
                    var headers = context.Response.Headers;
                    // Revalidated on every visit: an upgrade shows at once, an unchanged bundle costs a 304.
                    headers.CacheControl = "public, max-age=0, must-revalidate";
                    headers.ETag = asset.Value.ETag;
                    headers.Vary = "Accept-Encoding";
                    headers.XContentTypeOptions = "nosniff";
                    if (context.Request.Headers.IfNoneMatch.ToString().Split(',').Any(tag => tag.Trim() == asset.Value.ETag))
                    {
                        return Results.StatusCode(StatusCodes.Status304NotModified);
                    }
                    if (asset.Value.Gzipped) headers.ContentEncoding = "gzip";
                    return Results.Bytes(asset.Value.Body, contentType);
                });
            }
        }
        return group;
    }

    private static readonly ConcurrentDictionary<string, (byte[] Body, string ETag, bool Gzipped)?> Variants = new();

    /// <summary>An embedded asset ready to send: gzipped once when the client accepts it, with a validator.</summary>
    internal static (byte[] Body, string ETag, bool Gzipped)? AssetVariant(string name, bool gzip) =>
        Variants.GetOrAdd($"{name}:{gzip}", _ =>
        {
            using var stream = typeof(KaggerEndpointExtensions).Assembly.GetManifestResourceStream(name);
            if (stream is null) return null;
            using var raw = new MemoryStream();
            stream.CopyTo(raw);
            var bytes = raw.ToArray();
            var tag = Convert.ToHexString(SHA1.HashData(bytes))[..20].ToLowerInvariant() + (gzip ? "-gzip" : string.Empty);
            if (!gzip) return (bytes, $"\"{tag}\"", false);
            using var packed = new MemoryStream();
            using (var writer = new GZipStream(packed, CompressionLevel.SmallestSize, leaveOpen: true)) writer.Write(bytes);
            return (packed.ToArray(), $"\"{tag}\"", true);
        });

    /// <summary>Whether an Accept-Encoding header allows gzip, and does not rule it out with q=0.</summary>
    public static bool AcceptsGzip(string header)
    {
        foreach (var part in header.Split(','))
        {
            var fields = part.Split(';').Select(field => field.Trim()).ToArray();
            if (!fields[0].Equals("gzip", StringComparison.OrdinalIgnoreCase)) continue;
            foreach (var parameter in fields.Skip(1))
            {
                var pair = parameter.Replace(" ", string.Empty);
                if (pair.StartsWith("q=", StringComparison.OrdinalIgnoreCase)
                    && double.TryParse(pair[2..], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var q)
                    && q == 0) return false;
            }
            return true;
        }
        return false;
    }

    /// <summary>Builds the HTML page. Public so it can be tested or served another way.</summary>
    public static string RenderPage(KaggerOptions options, string root = "", string prefix = "/docs")
    {
        var mount = new Dictionary<string, object?>(options.Extra);
        void Set(string key, object? value)
        {
            if (value is not null) mount[key] = value;
        }
        static object? PerTheme(string? light, string? dark) =>
            light is null ? null : dark is null ? light : new Dictionary<string, string> { ["light"] = light, ["dark"] = dark };

        Set("url", options.SpecUrl.StartsWith('/') && !options.SpecUrl.StartsWith("//") ? root + options.SpecUrl : options.SpecUrl);
        Set("title", options.Title);
        Set("logo", PerTheme(options.Logo, options.LogoDark));
        Set("logoLayout", options.LogoLayout);
        Set("accentColor", PerTheme(options.AccentColor, options.AccentColorDark));
        Set("theme", options.Theme);
        Set("defaultServer", options.DefaultServer);
        if (!options.TryIt) mount["tryIt"] = false;
        if (!options.Schemas) mount["schemas"] = false;
        if (!options.Persist) mount["persist"] = false;

        // The options ride on the element as an attribute, so the page has no inline script for a
        // Content-Security-Policy to refuse.
        var json = WebUtility.HtmlEncode(JsonSerializer.Serialize(mount, new JsonSerializerOptions { Encoder = JavaScriptEncoder.Default }));
        var assets = WebUtility.HtmlEncode((options.AssetsUrl ?? root + prefix).TrimEnd('/'));
        var title = WebUtility.HtmlEncode(options.PageTitle);

        return $$"""
            <!doctype html>
            <html lang="en">
              <head>
                <meta charset="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <title>{{title}}</title>
                <link rel="icon" href="{{assets}}/kagger.svg" />
                <link rel="stylesheet" href="{{assets}}/kagger.css" />
              </head>
              <body>
                <div id="kagger" data-kagger="{{json}}"></div>
                <script src="{{assets}}/kagger.js"></script>
              </body>
            </html>

            """;
    }
}
