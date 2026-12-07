/**
 * The browser-safe half of the tour model: the shapes and the locale helper,
 * with no Node built-ins. The player imports this entry, so bundling it for a
 * browser never pulls in node:crypto.
 */
export * from './types.js';
export * from './locale.js';
