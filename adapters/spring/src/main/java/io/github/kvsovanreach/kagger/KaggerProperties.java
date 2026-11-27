package io.github.kvsovanreach.kagger;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings under the {@code kagger.*} prefix. */
@ConfigurationProperties(prefix = "kagger")
public class KaggerProperties {

  /** Whether the API reference is served at all. */
  private boolean enabled = true;

  /** Where the reference page is served. */
  private String path = "/docs";

  /** Where the OpenAPI document is served. The default matches springdoc-openapi. */
  private String specUrl = "/v3/api-docs";

  /** The page's title element. */
  private String pageTitle = "API reference";

  /** Name shown in the top bar. */
  private String title;

  /** URL of a logo image shown next to the title. */
  private String logo;

  /** How the logo is shown: replace (default) or cobrand, for "Kagger × yours". */
  private String logoLayout;

  /** Brand colour for buttons, links and highlights (any CSS colour). */
  private String accentColor;

  /** Colour theme: light, dark or auto. */
  private String theme;

  /** Server selected on load: a URL listed (or not) in the document's servers. */
  private String defaultServer;

  /** Whether visitors can send requests from the page. */
  private boolean tryIt = true;

  /** Load kagger.js and kagger.css from this URL instead of the bundled copies. */
  private String assetsUrl;

  public boolean isEnabled() { return enabled; }
  public void setEnabled(boolean enabled) { this.enabled = enabled; }
  public String getPath() { return path; }
  public void setPath(String path) { this.path = path; }
  public String getSpecUrl() { return specUrl; }
  public void setSpecUrl(String specUrl) { this.specUrl = specUrl; }
  public String getPageTitle() { return pageTitle; }
  public void setPageTitle(String pageTitle) { this.pageTitle = pageTitle; }
  public String getTitle() { return title; }
  public void setTitle(String title) { this.title = title; }
  public String getLogo() { return logo; }
  public void setLogo(String logo) { this.logo = logo; }
  public String getLogoLayout() { return logoLayout; }
  public void setLogoLayout(String logoLayout) { this.logoLayout = logoLayout; }
  public String getAccentColor() { return accentColor; }
  public void setAccentColor(String accentColor) { this.accentColor = accentColor; }
  public String getTheme() { return theme; }
  public void setTheme(String theme) { this.theme = theme; }
  public String getDefaultServer() { return defaultServer; }
  public void setDefaultServer(String defaultServer) { this.defaultServer = defaultServer; }
  public boolean isTryIt() { return tryIt; }
  public void setTryIt(boolean tryIt) { this.tryIt = tryIt; }
  public String getAssetsUrl() { return assetsUrl; }
  public void setAssetsUrl(String assetsUrl) { this.assetsUrl = assetsUrl; }
}
