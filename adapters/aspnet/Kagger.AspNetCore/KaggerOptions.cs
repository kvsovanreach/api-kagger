namespace Kagger.AspNetCore;

/// <summary>Settings for the reference page. Unset properties use Kagger's defaults.</summary>
public sealed class KaggerOptions
{
    /// <summary>Where the OpenAPI document is served. The default matches Swashbuckle.</summary>
    public string SpecUrl { get; set; } = "/swagger/v1/swagger.json";

    /// <summary>The page's title element.</summary>
    public string PageTitle { get; set; } = "API reference";

    /// <summary>Load kagger.js and kagger.css from this URL instead of the embedded copies.</summary>
    public string? AssetsUrl { get; set; }

    /// <summary>Name shown in the top bar.</summary>
    public string? Title { get; set; }

    /// <summary>URL of your logo.</summary>
    public string? Logo { get; set; }

    /// <summary>A different logo for the dark theme.</summary>
    public string? LogoDark { get; set; }

    /// <summary>"replace" (default) or "cobrand" to keep the Kagger mark beside yours.</summary>
    public string? LogoLayout { get; set; }

    /// <summary>Brand colour for buttons, links and highlights.</summary>
    public string? AccentColor { get; set; }

    /// <summary>A different brand colour for the dark theme.</summary>
    public string? AccentColorDark { get; set; }

    /// <summary>"light", "dark" or "auto".</summary>
    public string? Theme { get; set; }

    /// <summary>Server selected on load, by URL.</summary>
    public string? DefaultServer { get; set; }

    /// <summary>Whether visitors can send requests from the page.</summary>
    public bool TryIt { get; set; } = true;

    /// <summary>Whether the Schemas section is shown.</summary>
    public bool Schemas { get; set; } = true;

    /// <summary>Whether inputs and history are remembered in the visitor's browser.</summary>
    public bool Persist { get; set; } = true;

    /// <summary>Any other Kagger option by its JavaScript name, e.g. <c>Extra["lint"] = true</c>.</summary>
    public IDictionary<string, object?> Extra { get; } = new Dictionary<string, object?>();
}
