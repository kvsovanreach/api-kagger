# Kagger for ASP.NET Core

Serves the Kagger API reference from an ASP.NET Core (.NET 8+) application, reading the OpenAPI
document your app already publishes (Swashbuckle, NSwag or `Microsoft.AspNetCore.OpenApi`).

```csharp
using Kagger.AspNetCore;

app.MapKagger("/docs", options =>
{
    options.SpecUrl = "/swagger/v1/swagger.json";   // the default
    options.Title = "Acme API";
    options.Logo = "/logo.svg";
    options.LogoLayout = "cobrand";
    options.AccentColor = "#e11d48";
});
```

`MapKagger` returns an endpoint convention builder, so the docs can be protected like any other
endpoint: `app.MapKagger("/docs").RequireAuthorization();`.

Other options: `PageTitle`, `AssetsUrl`, `LogoDark`, `AccentColorDark`, `Theme`, `DefaultServer`,
`TryIt`, `Schemas` and `Persist`. Anything else goes in `Extra` by its JavaScript name, for example
`options.Extra["lint"] = true`.

## Install

The package is not on NuGet yet. From a checkout of the repository:

```sh
npm install && npm run build   # builds the bundle and copies it into the project to be embedded
dotnet add reference path/to/api-kagger/adapters/aspnet/Kagger.AspNetCore
```

## Status

Compiled with warnings as errors and tested inside a minimal .NET 8 application: the page, both
embedded assets, options, and endpoint conventions applied to the returned builder.
