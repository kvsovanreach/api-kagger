import type { CSSProperties, ReactElement } from 'react';
import type { KaggerOptions } from '../dist/types/kagger';

export interface KaggerProps extends KaggerOptions {
  /** Class for the element Kagger fills. Embedded (the default), that element needs a height. */
  className?: string;
  style?: CSSProperties;
}

/**
 * The API reference as a React component. Props are Kagger's options; `embedded` defaults to
 * true. Import the stylesheet once: `import 'api-kagger/kagger.css'`.
 */
export function Kagger(props: KaggerProps): ReactElement;
export default Kagger;
