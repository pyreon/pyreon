/**
 * The names that data never sets on an object: `JSON.parse` and an address may
 * give them as keys, and they are no fields. The only place that lists them.
 */
export const _isUnsafeKey = (key: string): boolean =>
  key === '__proto__' || key === 'constructor' || key === 'prototype'
