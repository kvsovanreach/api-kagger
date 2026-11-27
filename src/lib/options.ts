/** Options accepted by `Kagger.mount()`. */
export interface KaggerOptions {
  /** URL of an OpenAPI document (JSON or YAML). */
  url?: string;
  /** The OpenAPI document itself, as an object or as JSON/YAML text. Takes precedence over `url`. */
  spec?: string | object;
  /** Colour theme. `auto` (the default) follows the visitor's saved choice, then their system setting. */
  theme?: 'light' | 'dark' | 'auto';
  /** Show the "Open spec" button so visitors can load other documents. Off by default. */
  allowOpenSpec?: boolean;
  /** @internal URL of a sample document offered in the "Open spec" dialog. */
  sampleUrl?: string;
}
