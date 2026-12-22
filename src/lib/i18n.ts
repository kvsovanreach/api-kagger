import { useSyncExternalStore } from 'react';

/**
 * Interface translations. The English text is the key, so untranslated
 * strings simply stay in English: `t('Send request')`,
 * `t('{n} endpoints', { n: 12 })`.
 *
 * Covered: navigation, section labels, the console, dialogs, confirmation
 * prompts and the response and body checks. Not covered yet: the individual
 * findings of the spec health report, the version comparison and the
 * field-level validation details, which are generated from many small templates.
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
  // Prompts
  'Send this {verb} request?': 'ផ្ញើសំណើ {verb} នេះមែនទេ?',
  'Send this {verb} to {server}?': 'ផ្ញើ {verb} នេះទៅ {server} មែនទេ?',
  'Send {verb}': 'ផ្ញើ {verb}',
  'It is sent to the real server and may permanently delete data there.': 'សំណើនេះត្រូវបានផ្ញើទៅម៉ាស៊ីនមេពិតប្រាកដ ហើយអាចលុបទិន្នន័យនៅទីនោះជាអចិន្ត្រៃយ៍។',
  'It is sent to the real server and may change data there.': 'សំណើនេះត្រូវបានផ្ញើទៅម៉ាស៊ីនមេពិតប្រាកដ ហើយអាចផ្លាស់ប្តូរទិន្នន័យនៅទីនោះ។',
  'Reset this request?': 'កំណត់សំណើនេះឡើងវិញមែនទេ?',
  'What you entered for this endpoint is replaced by the examples from the spec.': 'អ្វីដែលអ្នកបានបញ្ចូលសម្រាប់ចំណុចបញ្ចប់នេះ នឹងត្រូវជំនួសដោយគំរូពីឯកសារ API។',
  'Save this request': 'រក្សាទុកសំណើនេះ',
  'It is added to your saved requests for this API, with everything entered here except files and credentials.': 'សំណើនេះនឹងត្រូវបន្ថែមទៅក្នុងសំណើដែលបានរក្សាទុក រួមទាំងអ្វីៗដែលបានបញ្ចូលនៅទីនេះ លើកលែងតែឯកសារ និងព័ត៌មានផ្ទៀងផ្ទាត់។',
  Name: 'ឈ្មោះ',
  Save: 'រក្សាទុក',
  'Save request': 'រក្សាទុកសំណើ',
  'Fill in the required fields: {names}.': 'សូមបំពេញវាលដែលចាំបាច់៖ {names}។',
  'Saved variables:': 'អថេរដែលបានរក្សាទុក៖',
  'Clear request history?': 'សម្អាតប្រវត្តិសំណើមែនទេ?',
  'This removes the history of {n} sent requests for this API from this browser. It cannot be undone.': 'ប្រវត្តិសំណើចំនួន {n} របស់ API នេះនឹងត្រូវលុបចេញពីកម្មវិធីរុករកនេះ។ មិនអាចត្រឡប់វិញបានទេ។',
  'Delete “{name}”?': 'លុប “{name}” មែនទេ?',
  'The saved request is removed from this browser. It cannot be undone.': 'សំណើដែលបានរក្សាទុកនឹងត្រូវលុបចេញពីកម្មវិធីរុករកនេះ។ មិនអាចត្រឡប់វិញបានទេ។',
  'Delete request': 'លុបសំណើ',
  'Remove all credentials?': 'លុបព័ត៌មានផ្ទៀងផ្ទាត់ទាំងអស់មែនទេ?',
  'Every token and key entered here is removed from this tab. Requests will be sent without them.': 'Token និងសោទាំងអស់ដែលបានបញ្ចូលនៅទីនេះ នឹងត្រូវលុបចេញពីផ្ទាំងនេះ។ សំណើនឹងត្រូវផ្ញើដោយគ្មានវា។',
  'Remove credentials': 'លុបព័ត៌មានផ្ទៀងផ្ទាត់',
  'Remove “{name}”?': 'លុប “{name}” មែនទេ?',
  'The environment and the credentials saved for it are removed when you save.': 'បរិស្ថាននេះ និងព័ត៌មានផ្ទៀងផ្ទាត់របស់វា នឹងត្រូវលុបនៅពេលអ្នករក្សាទុក។',
  'Remove environment': 'លុបបរិស្ថាន',
  'Run all': 'ដំណើរការទាំងអស់',
  Stop: 'បញ្ឈប់',
  'Streaming…': 'កំពុងទទួលជាបន្តបន្ទាប់…',
  'Waiting for the first event…': 'កំពុងរង់ចាំព្រឹត្តិការណ៍ដំបូង…',
  '{passed} passed, {failed} failed': 'ជោគជ័យ {passed} បរាជ័យ {failed}',
  'Running… {n} of {total}': 'កំពុងដំណើរការ… {n} នៃ {total}',
  'Run {n} saved requests against {server}?': 'ដំណើរការសំណើដែលបានរក្សាទុកចំនួន {n} ទៅកាន់ {server} មែនទេ?',
  '{n} of them can create, change or delete data on the real server.': 'ក្នុងនោះ {n} អាចបង្កើត ផ្លាស់ប្តូរ ឬលុបទិន្នន័យនៅលើម៉ាស៊ីនមេពិតប្រាកដ។',
  'Run requests': 'ដំណើរការសំណើ',
  // Dialog help text
  'Credentials are added to requests you send from this page and to the code samples. They are kept for this browser tab only.': 'ព័ត៌មានផ្ទៀងផ្ទាត់ត្រូវបានបន្ថែមទៅក្នុងសំណើដែលអ្នកផ្ញើពីទំព័រនេះ និងក្នុងកូដគំរូ។ វាត្រូវបានរក្សាទុកសម្រាប់តែផ្ទាំងនេះប៉ុណ្ណោះ។',
  'An environment is a base URL with its own credentials. Switch between them from the top bar; requests and code samples follow.': 'បរិស្ថានគឺជា URL មូលដ្ឋានដែលមានព័ត៌មានផ្ទៀងផ្ទាត់ផ្ទាល់ខ្លួន។ អ្នកអាចប្តូរបរិស្ថានពីរបារខាងលើ ហើយសំណើ និងកូដគំរូនឹងប្រែតាម។',
  'Requests you sent from this page, newest first. Pick one to load its inputs and response back into the console. Kept in this browser only.': 'សំណើដែលអ្នកបានផ្ញើពីទំព័រនេះ ដោយថ្មីបំផុតនៅខាងលើ។ ជ្រើសរើសមួយដើម្បីផ្ទុកទិន្នន័យ និងចម្លើយតបរបស់វាឡើងវិញ។ រក្សាទុកតែក្នុងកម្មវិធីរុករកនេះប៉ុណ្ណោះ។',
  'Nothing yet. Requests you send with “Try it” will be listed here.': 'មិនទាន់មានទេ។ សំណើដែលអ្នកផ្ញើដោយ “សាកល្បង” នឹងបង្ហាញនៅទីនេះ។',
  'Nothing saved yet. Use “Save…” in an endpoint’s console to keep a request by name, or import some below.': 'មិនទាន់មានអ្វីរក្សាទុកទេ។ ប្រើ “រក្សាទុក…” ដើម្បីរក្សាសំណើដោយដាក់ឈ្មោះ ឬនាំចូលខាងក្រោម។',
  'From the spec': 'ពីឯកសារ API',
  'Your own': 'របស់អ្នកផ្ទាល់',
  'Sign in to get a token…': 'ចូលដើម្បីទទួលបាន token…',
  // Response and body checks
  'The spec documents no responses for this endpoint.': 'ឯកសារ API មិនបានពិពណ៌នាចម្លើយតបសម្រាប់ចំណុចបញ្ចប់នេះទេ។',
  'Status {status} is not documented for this endpoint (documented: {list}).': 'ស្ថានភាព {status} មិនមានក្នុងឯកសារសម្រាប់ចំណុចបញ្ចប់នេះទេ (មានក្នុងឯកសារ៖ {list})។',
  'Matches the documented {status} response.': 'ត្រូវនឹងចម្លើយតប {status} ក្នុងឯកសារ។',
  'Status and content type match the documented {status} response.': 'ស្ថានភាព និងប្រភេទមាតិកា ត្រូវនឹងចម្លើយតប {status} ក្នុងឯកសារ។',
  'A body was returned, but the documented {status} response has none.': 'មានតួចម្លើយតបត្រឡប់មក ប៉ុន្តែចម្លើយតប {status} ក្នុងឯកសារគ្មានតួទេ។',
  'The body is empty, but the documented {status} response has one.': 'តួចម្លើយតបទទេ ប៉ុន្តែចម្លើយតប {status} ក្នុងឯកសារមានតួ។',
  'Content type {type} is not listed for the documented {status} response (documented: {list}).': 'ប្រភេទមាតិកា {type} មិនមានក្នុងចម្លើយតប {status} ក្នុងឯកសារទេ (មានក្នុងឯកសារ៖ {list})។',
  'The body is labelled as JSON but could not be parsed.': 'តួចម្លើយតបត្រូវបានសម្គាល់ថាជា JSON ប៉ុន្តែមិនអាចអានបានទេ។',
  '{n} difference from the documented {status} response.': 'ខុសពីចម្លើយតប {status} ក្នុងឯកសារ {n} ចំណុច។',
  '{n} differences from the documented {status} response.': 'ខុសពីចម្លើយតប {status} ក្នុងឯកសារ {n} ចំណុច។',
  'Valid JSON, and it fits the documented schema.': 'JSON ត្រឹមត្រូវ និងត្រូវនឹងគំរូទិន្នន័យក្នុងឯកសារ។',
  'Valid JSON.': 'JSON ត្រឹមត្រូវ។',
  'No body will be sent.': 'នឹងមិនមានតួសំណើត្រូវផ្ញើទេ។',
  'Not valid JSON:': 'JSON មិនត្រឹមត្រូវ៖',
  'Does not fit the documented schema:': 'មិនត្រូវនឹងគំរូទិន្នន័យក្នុងឯកសារ៖',
  Format: 'រៀបចំទម្រង់',
  'Save a value as a variable…': 'រក្សាទុកតម្លៃជាអថេរ…',
  'Update it from every response of this endpoint': 'ធ្វើបច្ចុប្បន្នភាពវាពីគ្រប់ចម្លើយតបរបស់ចំណុចបញ្ចប់នេះ',
  // Feedback, sign-in and the spec health dialog. Machine-drafted like the rest; not yet reviewed by a native speaker.
  'Was this helpful?': 'តើព័ត៌មាននេះមានប្រយោជន៍ទេ?',
  Yes: 'បាទ/ចាស',
  No: 'ទេ',
  'Glad to hear it. Anything to add?': 'រីករាយដែលបានឮដូច្នេះ។ មានអ្វីចង់បន្ថែមទេ?',
  'Sorry about that. What was missing or wrong?': 'សូមអភ័យទោស។ តើមានអ្វីខ្វះ ឬមិនត្រឹមត្រូវ?',
  'Send feedback': 'ផ្ញើមតិយោបល់',
  'Thanks for the feedback.': 'សូមអរគុណចំពោះមតិយោបល់។',
  'It could not be sent. Try again?': 'មិនអាចផ្ញើបានទេ។ សាកល្បងម្តងទៀត?',
  'Edit this endpoint': 'កែសម្រួលចំណុចបញ្ចប់នេះ',
  Scopes: 'វិសាលភាពសិទ្ធិ',
  'Register this redirect URL with the provider:': 'សូមចុះបញ្ជី URL បញ្ជូនបន្តនេះជាមួយអ្នកផ្តល់សេវា៖',
  'Waiting…': 'កំពុងរង់ចាំ…',
  'Sign in': 'ចូលគណនី',
  'Get a code': 'យកកូដ',
  'Sign out': 'ចាកចេញ',
  More: 'ច្រើនទៀត',
  'Light theme': 'ផ្ទៃភ្លឺ',
  'Dark theme': 'ផ្ទៃងងឹត',
  'Close search': 'បិទការស្វែងរក',
  'Private key': 'សោឯកជន',
  'Private key file': 'ឯកសារសោឯកជន',
  'Choose a key file': 'ជ្រើសរើសឯកសារសោ',
  'Use this key': 'ប្រើសោនេះ',
  Remove: 'ដកចេញ',
  'A {kind} key is loaded for this tab.': 'សោ {kind} ត្រូវបានផ្ទុកសម្រាប់ផ្ទាំងនេះ។',
  'Enter the client id it belongs to.': 'សូមបញ្ចូលលេខសម្គាល់ client របស់វា។',
  'The key stays in this browser tab, in memory only. It is never stored or sent: it is used to sign, and has to be added again after a reload.': 'សោនៅតែក្នុងផ្ទាំងកម្មវិធីរុករកនេះ ក្នុងអង្គចងចាំប៉ុណ្ណោះ។ វាមិនត្រូវបានរក្សាទុក ឬផ្ញើទេ៖ វាត្រូវបានប្រើដើម្បីចុះហត្ថលេខា ហើយត្រូវបញ្ចូលម្តងទៀតបន្ទាប់ពីផ្ទុកទំព័រឡើងវិញ។',
  Address: 'អាសយដ្ឋាន',
  Connect: 'ភ្ជាប់',
  Disconnect: 'ផ្តាច់',
  Connected: 'បានភ្ជាប់',
  'Connected.': 'បានភ្ជាប់។',
  'Connecting…': 'កំពុងភ្ជាប់…',
  'Not connected': 'មិនទាន់ភ្ជាប់',
  Message: 'សារ',
  Messages: 'សារ',
  'Send message': 'ផ្ញើសារ',
  received: 'បានទទួល',
  sent: 'បានផ្ញើ',
  Clear: 'សម្អាត',
  'Fill in {names} first.': 'សូមបំពេញ {names} ជាមុនសិន។',
  'Connect to see messages as they arrive.': 'ភ្ជាប់ដើម្បីមើលសារនៅពេលវាមកដល់។',
  'Connect, then send a message. Whatever the server sends back appears here.': 'ភ្ជាប់ រួចផ្ញើសារ។ អ្វីដែលម៉ាស៊ីនមេឆ្លើយតបនឹងបង្ហាញនៅទីនេះ។',
  'The connection failed. The server may be unreachable, or it may refuse connections from this page.': 'ការភ្ជាប់បរាជ័យ។ ម៉ាស៊ីនមេប្រហែលជាមិនអាចទាក់ទងបាន ឬបដិសេធការភ្ជាប់ពីទំព័រនេះ។',
  'Signed in': 'បានចូលគណនី',
  'Sign in to read this reference': 'សូមចូលគណនីដើម្បីអានឯកសារនេះ',
  'These docs are for people with an account. You will be taken to the sign-in page and brought back here.': 'ឯកសារនេះសម្រាប់អ្នកដែលមានគណនី។ អ្នកនឹងត្រូវនាំទៅទំព័រចូលគណនី រួចត្រឡប់មកទីនេះវិញ។',
  'Get token': 'យក token',
  Errors: 'កំហុស',
  Warnings: 'ការព្រមាន',
  Suggestions: 'សំណូមពរ',
  'Things in the spec that make this reference harder to read or the console harder to use. Shown to you because the lint option is on; visitors of embedded docs do not see it.':
    'ចំណុចនៅក្នុង spec ដែលធ្វើឱ្យឯកសារនេះពិបាកអាន ឬធ្វើឱ្យកុងសូលពិបាកប្រើ។ បង្ហាញដល់អ្នកដោយសារជម្រើស lint ត្រូវបានបើក អ្នកទស្សនាឯកសារដែលបានបង្កប់មិនឃើញវាទេ។',
  'No problems found. Every endpoint has what the reference and the console need.': 'រកមិនឃើញបញ្ហាទេ។ គ្រប់ចំណុចបញ្ចប់មានអ្វីដែលឯកសារ និងកុងសូលត្រូវការ។',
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
