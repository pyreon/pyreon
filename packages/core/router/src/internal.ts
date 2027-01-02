/**
 * `@pyreon/router/internal` — NOT public API.
 *
 * What `@pyreon/server` and `@pyreon/zero` need of the router to answer one
 * rendered page for many addresses, to take the `search` a route file exports,
 * to say why an address has no page, to compare the names in an address, to
 * know which route files a page shows, to hand a redirect to the browser, to
 * load a page as a document, to wait before they hydrate, to know that a wait
 * outlived the page, to ask the server before they mount, and to ask a guard of
 * their own a second time, behind the steps of the route. And what
 * `@pyreon/a11y` needs to tell the page an app starts with from one that comes
 * after an error.
 * These names can change in any release, including a patch.
 */
export { _askAgain, _askFirst, _beforeHydration, _isAfterError, _lifeOf } from './life'
export { _readPath, _searchProblem } from './match'
export { _asDocument, _redirectForRouter } from './redirect'
export { _exportedSearch, _lazyExportedSearch } from './search'
export { _noteViews, _shownRoutes } from './shown-routes'
export { _hydrateStored, _otherQuery, _storedQuery } from './stored-page'
