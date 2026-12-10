import { installGlobal } from './index.js';

// The script tag is the whole API surface for a page with no build step.
if (typeof window !== 'undefined') {
  installGlobal(window as Window & typeof globalThis);
}
