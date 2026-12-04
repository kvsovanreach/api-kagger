using System.IO.Compression;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Kagger.AspNetCore;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;

public class KaggerTests
{
    /// <summary>The options a page will mount with, read back from its data-kagger attribute.</summary>
    private static JsonElement OptionsOf(string html)
    {
        var found = Regex.Match(html, "<div id=\"kagger\" data-kagger=\"([^\"]*)\"></div>");
        Assert.True(found.Success, "the page has no data-kagger element");
        return JsonDocument.Parse(WebUtility.HtmlDecode(found.Groups[1].Value)).RootElement;
    }

    private static async Task<HttpClient> Serve(string pattern = "/docs", Action<KaggerOptions>? configure = null, string? pathBase = null)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        var app = builder.Build();
        if (pathBase is not null) app.UsePathBase(pathBase);
        app.UseRouting();
        app.MapKagger(pattern, configure);
        app.MapGet("/health", () => "ok");
        await app.StartAsync();
        return app.GetTestClient();
    }

    [Fact]
    public void RenderPage_mounts_from_an_attribute_with_no_inline_script()
    {
        var options = new KaggerOptions { Title = "Acme </script><b>", PageTitle = "Acme <API>", AccentColor = "#e11d48", AccentColorDark = "#ff9aa2", TryIt = false };
        options.Extra["lint"] = true;
        var html = KaggerEndpointExtensions.RenderPage(options, root: "/app", prefix: "/docs");

        var mount = OptionsOf(html);
        Assert.Equal("/app/swagger/v1/swagger.json", mount.GetProperty("url").GetString());
        // A value that looks like markup comes back as it went in, and adds no element to the page.
        Assert.Equal("Acme </script><b>", mount.GetProperty("title").GetString());
        Assert.Equal("#ff9aa2", mount.GetProperty("accentColor").GetProperty("dark").GetString());
        Assert.False(mount.GetProperty("tryIt").GetBoolean());
        Assert.True(mount.GetProperty("lint").GetBoolean());
        Assert.False(mount.TryGetProperty("logo", out _));

        Assert.Contains("<title>Acme &lt;API&gt;</title>", html);
        Assert.Contains("src=\"/app/docs/kagger.js\"", html);
        Assert.Contains("rel=\"icon\" href=\"/app/docs/kagger.svg\"", html);
        Assert.Single(Regex.Matches(html, "<script"));
        Assert.DoesNotContain("Kagger.mount", html);
        Assert.DoesNotContain("</script><b>", html);
    }

    [Fact]
    public void An_absolute_spec_url_and_assets_url_are_left_alone()
    {
        var html = KaggerEndpointExtensions.RenderPage(new KaggerOptions { SpecUrl = "https://specs.example/acme.yaml", AssetsUrl = "https://cdn.example/kagger/" }, root: "/app");
        Assert.Equal("https://specs.example/acme.yaml", OptionsOf(html).GetProperty("url").GetString());
        Assert.Contains("href=\"https://cdn.example/kagger/kagger.css\"", html);
    }

    [Theory]
    [InlineData("gzip", true)]
    [InlineData("br, GZIP;q=0.5", true)]
    [InlineData("gzip;q=0, br", false)]
    [InlineData("gzip; q=0.0", false)]
    [InlineData("identity", false)]
    [InlineData("", false)]
    public void AcceptsGzip_reads_the_header(string header, bool expected) => Assert.Equal(expected, KaggerEndpointExtensions.AcceptsGzip(header));

    [Fact]
    public async Task Serves_the_page_and_the_bundle()
    {
        var client = await Serve();
        var page = await client.GetAsync("/docs");
        Assert.Equal(HttpStatusCode.OK, page.StatusCode);
        Assert.StartsWith("text/html", page.Content.Headers.ContentType!.ToString());
        Assert.Equal("nosniff", page.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("/swagger/v1/swagger.json", OptionsOf(await page.Content.ReadAsStringAsync()).GetProperty("url").GetString());

        var script = await client.GetAsync("/docs/kagger.js");
        Assert.Equal(HttpStatusCode.OK, script.StatusCode);
        Assert.StartsWith("text/javascript", script.Content.Headers.ContentType!.ToString());
        Assert.Contains("Kagger", await script.Content.ReadAsStringAsync());
        Assert.StartsWith("text/css", (await client.GetAsync("/docs/kagger.css")).Content.Headers.ContentType!.ToString());
        Assert.StartsWith("text/css", (await client.GetAsync("/docs/kagger-khmer.css")).Content.Headers.ContentType!.ToString());
        Assert.Equal("image/svg+xml", (await client.GetAsync("/docs/kagger.svg")).Content.Headers.ContentType!.MediaType);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/docs/other.js")).StatusCode);
        Assert.Equal("ok", await client.GetStringAsync("/health"));
    }

    [Fact]
    public async Task The_bundle_is_compressed_and_revalidated()
    {
        var client = await Serve();
        var plain = await client.GetAsync("/docs/kagger.js");
        var raw = await plain.Content.ReadAsByteArrayAsync();
        Assert.Empty(plain.Content.Headers.ContentEncoding);
        Assert.Equal("nosniff", plain.Headers.GetValues("X-Content-Type-Options").Single());

        var request = new HttpRequestMessage(HttpMethod.Get, "/docs/kagger.js");
        request.Headers.TryAddWithoutValidation("Accept-Encoding", "br;q=0, gzip");
        var packed = await client.SendAsync(request);
        Assert.Equal("gzip", packed.Content.Headers.ContentEncoding.Single());
        Assert.Contains("Accept-Encoding", packed.Headers.Vary);
        var bytes = await packed.Content.ReadAsByteArrayAsync();
        Assert.True(bytes.Length < raw.Length / 2, $"{bytes.Length} of {raw.Length}");
        using var unpacked = new MemoryStream();
        using (var gzip = new GZipStream(new MemoryStream(bytes), CompressionMode.Decompress)) gzip.CopyTo(unpacked);
        Assert.Equal(raw, unpacked.ToArray());
        Assert.NotEqual(plain.Headers.ETag!.Tag, packed.Headers.ETag!.Tag);

        var again = new HttpRequestMessage(HttpMethod.Get, "/docs/kagger.js");
        again.Headers.TryAddWithoutValidation("Accept-Encoding", "gzip");
        again.Headers.TryAddWithoutValidation("If-None-Match", packed.Headers.ETag.Tag);
        var unchanged = await client.SendAsync(again);
        Assert.Equal(HttpStatusCode.NotModified, unchanged.StatusCode);
        Assert.Empty(await unchanged.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task A_custom_path_a_path_base_and_external_assets()
    {
        var client = await Serve("/reference/", o => o.SpecUrl = "/openapi.json", pathBase: "/app");
        var html = await client.GetStringAsync("/app/reference");
        Assert.Equal("/app/openapi.json", OptionsOf(html).GetProperty("url").GetString());
        Assert.Contains("src=\"/app/reference/kagger.js\"", html);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/app/reference/kagger.css")).StatusCode);

        var external = await Serve("/docs", o => o.AssetsUrl = "https://cdn.example/kagger");
        Assert.Contains("src=\"https://cdn.example/kagger/kagger.js\"", await external.GetStringAsync("/docs"));
        Assert.Equal(HttpStatusCode.NotFound, (await external.GetAsync("/docs/kagger.js")).StatusCode);
    }
}
