/**
 * `@pyreon/router/internal` — NOT public API.
 *
 * What `@pyreon/server` and `@pyreon/zero` need of the router to answer one
 * rendered page for many addresses, to take the `search` a route file exports,
 * to say why an address has no page, to hand a redirect to the browser, and to
 * know that a wait outlived the page.
 * These names can change in any release, including a patch.
 */
export { _lifeOf } from './life'
export { _searchProblem } from './match'
export { _redirectForRouter } from './redirect'
export { _exportedSearch, _lazyExportedSearch } from './search'
export { _hydrateStored, _otherQuery, _storedQuery } from './stored-page'
