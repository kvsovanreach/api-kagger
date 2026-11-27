import { useSyncExternalStore } from 'react';

/**
 * Interface translations. The English text is the key, so untranslated
 * strings simply stay in English: `t('Send request')`,
 * `t('{n} endpoints', { n: 12 })`.
 *
 * Covered so far: navigation, section labels, the console's buttons and the
 * dialogs' titles and actions. Longer explanatory text, validation and lint
 * messages are not translated yet.
 */

export type Messages = Record<string, string>;

/** Khmer. Technical terms that Khmer developers use in English (cURL, PDF, API) are kept. */
const KM: Messages = {
  'Skip to content': 'រំលងទៅមាតិកា',
  Search: 'ស្វែងរក',
  'Search endpoints, parameters, fields and schemas': 'ស្វែងរកចំណុចបញ្ចប់ ប៉ារ៉ាម៉ែត្រ វាល និងគំរូទិន្នន័យ',
  Filter: 'ត្រង',
  Introduction: 'សេចក្តីផ្តើម',
  Guides: 'មគ្គុទ្ទេសក៍',
  Schemas: 'គំរូទិន្នន័យ',
  'The data models this API sends and receives.': 'គំរូទិន្នន័យដែល API នេះផ្ញើ និងទទួល។',
  Environment: 'បរិស្ថាន',
  Server: 'ម៉ាស៊ីនមេ',
  'Manage environments…': 'គ្រប់គ្រងបរិស្ថាន…',
  'Variables…': 'អថេរ…',
  Authorize: 'ផ្ទៀងផ្ទាត់សិទ្ធិ',
  Authorized: 'បានផ្ទៀងផ្ទាត់',
  'Open spec': 'បើកឯកសារ API',
  'Loading spec…': 'កំពុងផ្ទុក…',
  '{n} endpoints': 'ចំណុចបញ្ចប់ {n}',
  '{n} endpoint': 'ចំណុចបញ្ចប់ {n}',
  'Print / PDF': 'បោះពុម្ព / PDF',
  'What changed': 'អ្វីដែលបានផ្លាស់ប្តូរ',
  'Nothing matches “{q}”.': 'រកមិនឃើញ “{q}” ទេ។',
  Deprecated: 'លែងប្រើ',
  Public: 'សាធារណៈ',
  'Path parameters': 'ប៉ារ៉ាម៉ែត្រផ្លូវ',
  'Query parameters': 'ប៉ារ៉ាម៉ែត្រសំណួរ',
  Headers: 'ក្បាលសំណើ',
  Cookies: 'ខូគី',
  'Request body': 'តួសំណើ',
  Payload: 'ទិន្នន័យផ្ញើ',
  Responses: 'ចម្លើយតប',
  'Respond with': 'ឆ្លើយតបដោយ',
  Callbacks: 'ការហៅត្រឡប់',
  required: 'ចាំបាច់',
  'read-only': 'អានប៉ុណ្ណោះ',
  'write-only': 'សរសេរប៉ុណ្ណោះ',
  deprecated: 'លែងប្រើ',
  'Show fields': 'បង្ហាញវាល',
  'Hide fields': 'លាក់វាល',
  'Show item fields': 'បង្ហាញវាលរបស់ធាតុ',
  'Hide item fields': 'លាក់វាលរបស់ធាតុ',
  'Try it': 'សាកល្បង',
  Close: 'បិទ',
  Body: 'តួ',
  Reset: 'កំណត់ឡើងវិញ',
  'Save…': 'រក្សាទុក…',
  'Send request': 'ផ្ញើសំណើ',
  'Sending…': 'កំពុងផ្ញើ…',
  'Example response': 'ចម្លើយតបគំរូ',
  'Example payload': 'ទិន្នន័យគំរូ',
  'Request failed': 'សំណើបរាជ័យ',
  'Copy as cURL': 'ចម្លងជា cURL',
  'This endpoint needs credentials.': 'ចំណុចបញ្ចប់នេះត្រូវការព័ត៌មានផ្ទៀងផ្ទាត់។',
  Requests: 'សំណើ',
  Environments: 'បរិស្ថាន',
  Variables: 'អថេរ',
  'Spec health': 'សុខភាពឯកសារ API',
  'Save credentials': 'រក្សាទុកព័ត៌មានផ្ទៀងផ្ទាត់',
  'Clear all': 'សម្អាតទាំងអស់',
  Cancel: 'បោះបង់',
  'Saved ({n})': 'បានរក្សាទុក ({n})',
  'History ({n})': 'ប្រវត្តិ ({n})',
  'Clear history': 'សម្អាតប្រវត្តិ',
  'Import…': 'នាំចូល…',
  Import: 'នាំចូល',
  Export: 'នាំចេញ',
  'Save environments': 'រក្សាទុកបរិស្ថាន',
  'Add environment': 'បន្ថែមបរិស្ថាន',
  'Save variables': 'រក្សាទុកអថេរ',
  'Add variable': 'បន្ថែមអថេរ',
  "Don't ask again in this tab": 'កុំសួរម្តងទៀតក្នុងផ្ទាំងនេះ',
};

const BUILT_IN: Record<string, Messages> = { en: {}, km: KM };
export const LOCALES = [
  { id: 'en', label: 'English' },
  { id: 'km', label: 'ខ្មែរ' },
];

let locale = 'en';
let messages: Messages = {};
const listeners = new Set<() => void>();

/**
 * Sets the interface language. `overrides` replace or add individual strings,
 * and can supply a whole language of your own under any locale name.
 */
export function setLocale(next: string, overrides: Messages = {}): void {
  const merged = { ...(BUILT_IN[next] ?? {}), ...overrides };
  if (next === locale && JSON.stringify(merged) === JSON.stringify(messages)) return;
  locale = next;
  messages = merged;
  listeners.forEach((notify) => notify());
}

export function translate(text: string, values?: Record<string, string | number>): string {
  const template = messages[text] ?? text;
  return values ? template.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match)) : template;
}

export type Translate = typeof translate;

/** The translate function, re-rendering the component when the language changes. */
export function useT(): Translate {
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => messages,
  );
  return translate;
}

export const currentLocale = () => locale;

const CHOICE_KEY = 'kagger.locale';

/** The language a visitor picked with the switcher, if any. */
export function savedLocale(): string | null {
  try {
    return localStorage.getItem(CHOICE_KEY);
  } catch {
    return null;
  }
}

export function saveLocale(next: string): void {
  try {
    localStorage.setItem(CHOICE_KEY, next);
  } catch {
    /* storage unavailable: the choice lasts for this page */
  }
}
