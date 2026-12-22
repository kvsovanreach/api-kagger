/**
 * The version of Kagger that is running. It is written in when the bundle is built, from
 * package.json, so it always names the package that was installed: nothing has to be kept in step
 * by hand. Shown at the foot of the sidebar, set on the root element as `data-kagger-version`,
 * and exported as `Kagger.version`.
 */
export const VERSION: string = typeof __KAGGER_VERSION__ === 'string' ? __KAGGER_VERSION__ : 'dev';
