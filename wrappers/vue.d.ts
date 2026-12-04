import type { DefineComponent } from 'vue';
import type { KaggerOptions } from '../dist/types/kagger';

/**
 * The API reference as a Vue 3 component: `<Kagger :options="{ url }" @event="onEvent" />`.
 * `embedded` defaults to true. Import the stylesheet once: `import 'api-kagger/kagger.css'`.
 */
export const Kagger: DefineComponent<{ options?: KaggerOptions }, object, object, object, object, object, object, { event: (name: string, detail: Record<string, unknown>) => void }>;
export default Kagger;
