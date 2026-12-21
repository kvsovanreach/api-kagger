# Kagger Spring Boot Starter

Serves the Kagger API reference from a Spring Boot 3 (Spring MVC) application. Add the starter and
open `/docs`; it reads the OpenAPI document from `/v3/api-docs`, which is where
[springdoc-openapi](https://springdoc.org) publishes it.

```xml
<dependency>
  <groupId>io.github.kvsovanreach</groupId>
  <artifactId>kagger-spring-boot-starter</artifactId>
  <version>0.1.1</version>
</dependency>
```

## Configuration

```properties
kagger.path=/docs                  # where the page is served
kagger.spec-url=/v3/api-docs       # where the OpenAPI document is served
kagger.title=Acme API              # name in the top bar
kagger.logo=/logo.svg
kagger.logo-dark=/logo-white.svg   # optional: a different logo for the dark theme
kagger.logo-layout=replace         # or cobrand, to show "Kagger × your logo"
kagger.accent-color=#e11d48
kagger.accent-color-dark=#ff9aa2   # optional: a different accent for the dark theme
kagger.theme=auto                  # light, dark or auto
kagger.try-it=true                 # false for read-only docs
kagger.schemas=true                # false hides the Schemas section
kagger.persist=true                # false stops remembering inputs and history in the browser
kagger.oauth-client-id=            # pre-fills the OAuth 2 sign-in form
kagger.oauth-scopes=               # comma-separated scopes ticked by default
kagger.default-server=https://staging.acme.dev
kagger.page-title=API reference    # the page's <title>
kagger.assets-url=                 # load kagger.js/css from elsewhere instead of the bundled copies
kagger.enabled=true
```

The servlet context path is added to `kagger.spec-url` and to the asset URLs automatically.

The bundle (`kagger.js`, `kagger.css` and `kagger-khmer.css`, the last fetched only by pages that
show Khmer text) is a static resource of the starter. Spring answers repeat visits with a `304`
already; set `server.compression.enabled=true` to send it compressed (Spring Boot's default
list of compressible types already covers scripts and stylesheets). The page itself carries
`X-Content-Type-Options: nosniff`.

## Install

The starter is not on Maven Central yet. From a checkout of the repository:

```sh
npm install && npm run build       # builds the bundle and copies it into this module
cd adapters/spring && mvn install  # installs the starter into your local Maven repository
```

Requires Java 17+ and Spring Boot 3. WebFlux applications are not supported.
