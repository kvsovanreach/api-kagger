// <Kagger /> for Vue 3 applications: `import { Kagger } from 'api-kagger/vue'`.
// A thin wrapper around mount(): Kagger renders itself into the element this component owns.
import { defineComponent, h, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { mount } from '../dist/lib/kagger.mjs';

/**
 * `<Kagger :options="{ url: '/openapi.json' }" class="docs" />`
 *
 * `options` are Kagger's options. `embedded` defaults to true, since inside an application
 * Kagger should scroll in its own box and leave the address bar to your router; give the
 * element a height. Events (`navigate`, `section`, `request`, …) are emitted as `event` with
 * the name and the detail, in addition to any `onEvent` in the options.
 */
export const Kagger = defineComponent({
  name: 'Kagger',
  props: { options: { type: Object, default: () => ({}) } },
  emits: ['event'],
  setup(props, { emit }) {
    const element = ref(null);
    let instance = null;
    const current = () => ({
      embedded: true,
      ...props.options,
      onEvent: (name, detail) => {
        props.options.onEvent?.(name, detail);
        emit('event', name, detail);
      },
    });
    onMounted(() => {
      instance = mount(element.value, current());
    });
    watch(() => props.options, () => instance?.update(current()), { deep: true });
    onBeforeUnmount(() => {
      instance?.unmount();
      instance = null;
    });
    return () => h('div', { ref: element });
  },
});

export default Kagger;
