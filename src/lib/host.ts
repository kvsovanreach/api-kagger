import { createContext } from 'react';
import type { KaggerPlugin } from './plugins';

/**
 * What the embedding page asked for that individual sections need: where
 * feedback goes, how to link to an endpoint's source, and how to report what
 * happens. Provided once by the app; read by the sections.
 */
export interface Host {
  /** Sends feedback about an endpoint; undefined when feedback is off. */
  sendFeedback?: (feedback: Feedback) => Promise<void>;
  /** Link to edit an endpoint's description, when an `editUrl` template was given. */
  editLink?: (endpoint: { operationId?: string; method: string; path: string; tag: string }) => string;
  /** Reports an event to the `onEvent` option and as a `kagger:event` DOM event. */
  emit: (name: string, detail?: Record<string, unknown>) => void;
  /** The host page's plugins; see lib/plugins. */
  plugins?: KaggerPlugin[];
}

export interface Feedback {
  operationId?: string;
  method: string;
  path: string;
  helpful: boolean;
  comment: string;
}

export const HostContext = createContext<Host>({ emit: () => {} });
