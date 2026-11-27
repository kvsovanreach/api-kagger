package io.github.kvsovanreach.kagger;

import jakarta.servlet.http.HttpServletRequest;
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
  public String page(HttpServletRequest request) {
    String context = request.getContextPath();
    String assets = properties.getAssetsUrl() != null
        ? properties.getAssetsUrl().replaceAll("/+$", "")
        : context + BUNDLED_ASSETS;

    Map<String, Object> options = new LinkedHashMap<>();
    options.put("url", withContext(context, properties.getSpecUrl()));
    options.put("title", properties.getTitle());
    options.put("logo", properties.getLogo());
    options.put("logoLayout", properties.getLogoLayout());
    options.put("accentColor", properties.getAccentColor());
    options.put("theme", properties.getTheme());
    options.put("defaultServer", properties.getDefaultServer());
    if (!properties.isTryIt()) {
      options.put("tryIt", false);
    }

    return """
        <!doctype html>
        <html lang="en">
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <title>%s</title>
            <link rel="stylesheet" href="%s/kagger.css" />
          </head>
          <body>
            <div id="kagger"></div>
            <script src="%s/kagger.js"></script>
            <script>Kagger.mount('#kagger', %s);</script>
          </body>
        </html>
        """.formatted(escapeHtml(properties.getPageTitle()), escapeHtml(assets), escapeHtml(assets), toJson(options));
  }

  /** Site-relative URLs get the servlet context path; absolute ones are left alone. */
  private static String withContext(String context, String url) {
    return url != null && url.startsWith("/") && !url.startsWith("//") ? context + url : url;
  }

  static String escapeHtml(String value) {
    return value == null ? "" : value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
  }

  /** Writes a flat map as JSON that is safe inside a script element; null values are skipped. */
  static String toJson(Map<String, Object> values) {
    StringJoiner json = new StringJoiner(",", "{", "}");
    values.forEach((key, value) -> {
      if (value != null) {
        json.add(quote(key) + ":" + (value instanceof String s ? quote(s) : String.valueOf(value)));
      }
    });
    return json.toString();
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
