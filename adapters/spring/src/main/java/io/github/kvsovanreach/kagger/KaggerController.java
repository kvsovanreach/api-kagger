package io.github.kvsovanreach.kagger;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.StringJoiner;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ResponseBody;

/** Serves the HTML page that loads Kagger and points it at the OpenAPI document. */
@Controller
public class KaggerController {

  /** Bundled assets live in META-INF/resources/webjars/kagger, which Spring Boot serves here. */
  static final String BUNDLED_ASSETS = "/webjars/kagger";

  private final KaggerProperties properties;

  public KaggerController(KaggerProperties properties) {
    this.properties = properties;
  }

  @GetMapping(value = "${kagger.path:/docs}", produces = MediaType.TEXT_HTML_VALUE)
  @ResponseBody
  public String page(HttpServletRequest request, HttpServletResponse response) {
    // Never let a browser guess a different type for what is served here.
    response.setHeader("X-Content-Type-Options", "nosniff");
    String context = request.getContextPath();
    String assets = properties.getAssetsUrl() != null
        ? properties.getAssetsUrl().replaceAll("/+$", "")
        : context + BUNDLED_ASSETS;

    Map<String, Object> options = new LinkedHashMap<>();
    options.put("url", withContext(context, properties.getSpecUrl()));
    options.put("title", properties.getTitle());
    options.put("logo", perTheme(properties.getLogo(), properties.getLogoDark()));
    options.put("logoLayout", properties.getLogoLayout());
    options.put("accentColor", perTheme(properties.getAccentColor(), properties.getAccentColorDark()));
    options.put("theme", properties.getTheme());
    options.put("defaultServer", properties.getDefaultServer());
    if (!properties.isTryIt()) {
      options.put("tryIt", false);
    }
    if (!properties.isSchemas()) {
      options.put("schemas", false);
    }
    if (!properties.isPersist()) {
      options.put("persist", false);
    }
    if (properties.getOauthClientId() != null || !properties.getOauthScopes().isEmpty()) {
      Map<String, Object> oauth = new LinkedHashMap<>();
      oauth.put("clientId", properties.getOauthClientId());
      oauth.put("scopes", properties.getOauthScopes().isEmpty() ? null : properties.getOauthScopes());
      options.put("oauth", oauth);
    }

    return """
        <!doctype html>
        <html lang="en">
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <title>%s</title>
            <link rel="icon" href="%s/kagger.svg" />
            <link rel="stylesheet" href="%s/kagger.css" />
          </head>
          <body>
            <div id="kagger" data-kagger="%s"></div>
            <script src="%s/kagger.js"></script>
          </body>
        </html>
        """.formatted(escapeHtml(properties.getPageTitle()), escapeHtml(assets), escapeHtml(assets), escapeHtml(toJson(options)), escapeHtml(assets));
  }

  /** One value for both themes, or a {light, dark} pair when a dark variant is set. */
  private static Object perTheme(String light, String dark) {
    if (dark == null) {
      return light;
    }
    Map<String, Object> pair = new LinkedHashMap<>();
    pair.put("light", light);
    pair.put("dark", dark);
    return pair;
  }

  /** Site-relative URLs get the servlet context path; absolute ones are left alone. */
  private static String withContext(String context, String url) {
    return url != null && url.startsWith("/") && !url.startsWith("//") ? context + url : url;
  }

  static String escapeHtml(String value) {
    return value == null ? "" : value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
  }

  /** Writes a map as JSON that is safe inside a script element; null values are skipped. */
  static String toJson(Map<String, Object> values) {
    StringJoiner json = new StringJoiner(",", "{", "}");
    values.forEach((key, value) -> {
      if (value != null) {
        json.add(quote(key) + ":" + jsonValue(value));
      }
    });
    return json.toString();
  }

  @SuppressWarnings("unchecked")
  private static String jsonValue(Object value) {
    if (value instanceof String s) {
      return quote(s);
    }
    if (value instanceof Map<?, ?> map) {
      return toJson((Map<String, Object>) map);
    }
    if (value instanceof Iterable<?> items) {
      StringJoiner json = new StringJoiner(",", "[", "]");
      items.forEach(item -> json.add(jsonValue(item)));
      return json.toString();
    }
    return String.valueOf(value);
  }

  private static String quote(String value) {
    StringBuilder out = new StringBuilder("\"");
    for (char c : value.toCharArray()) {
      switch (c) {
        case '"' -> out.append("\\\"");
        case '\\' -> out.append("\\\\");
        case '\n' -> out.append("\\n");
        case '\r' -> out.append("\\r");
        case '\t' -> out.append("\\t");
        default -> {
          // Escape '<' and '>' too, so a value can never close the script element.
          if (c < 0x20 || c == '<' || c == '>' || c == ' ' || c == ' ') {
            out.append(String.format("\\u%04x", (int) c));
          } else {
            out.append(c);
          }
        }
      }
    }
    return out.append('"').toString();
  }
}
