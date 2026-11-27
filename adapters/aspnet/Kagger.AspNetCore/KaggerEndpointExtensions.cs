using System.Net;
using System.Reflection;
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
            return Results.Content(RenderPage(options, root, prefix), "text/html; charset=utf-8");
        });

        if (options.AssetsUrl is null)
        {
            foreach (var (name, contentType) in Assets)
            {
                group.MapGet($"{prefix}/{name}", (HttpContext context) =>
                {
                    var stream = typeof(KaggerEndpointExtensions).Assembly.GetManifestResourceStream(name);
                    if (stream is null)
                    {
                        return Results.Problem($"Kagger: {name} was not embedded. Build Kagger so the bundle is copied into the project, or set AssetsUrl.");
                    }
                    context.Response.Headers.CacheControl = "public, max-age=3600";
                    return Results.Stream(stream, contentType);
                });
            }
        }
        return group;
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

        // The default encoder escapes <, > and &, so a value cannot close the script element.
        var json = JsonSerializer.Serialize(mount, new JsonSerializerOptions { Encoder = JavaScriptEncoder.Default });
        var assets = WebUtility.HtmlEncode((options.AssetsUrl ?? root + prefix).TrimEnd('/'));
        var title = WebUtility.HtmlEncode(options.PageTitle);

        return $$"""
            <!doctype html>
            <html lang="en">
              <head>
                <meta charset="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <title>{{title}}</title>
                <link rel="stylesheet" href="{{assets}}/kagger.css" />
              </head>
              <body>
                <div id="kagger"></div>
                <script src="{{assets}}/kagger.js"></script>
                <script>Kagger.mount('#kagger', {{json}});</script>
              </body>
            </html>

            """;
    }
}
