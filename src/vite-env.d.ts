/// <reference types="vite/client" />
declare const __KAGGER_VERSION__: string;

interface ImportMetaEnv {
  /** URL of a logo for the standalone app. */
  readonly VITE_KAGGER_LOGO?: string;
  /** `cobrand` shows that logo beside the Kagger mark instead of replacing it. */
  readonly VITE_KAGGER_LOGO_LAYOUT?: string;
}
