/**
 * `@pyreon/server/internal-shared` — NOT public API.
 *
 * What a module that runs on both sides may import: nothing here reaches a
 * `node:` module, so the dev server can serve it to the browser. zero's
 * `./session` and `./csp` hold middleware next to a hook for components, and
 * need these three for them.
 */
export { _registerFrameworkLocal } from './framework-locals'
export { useRequestLocals } from './middleware'
export { oncePerRequest } from './once-per-request'
