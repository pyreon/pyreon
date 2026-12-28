/**
 * What a Pyreon component shows in a Vue app: the rows of a `<For>`, the
 * fallback of a `<Suspense>` or an `<ErrorBoundary>`, the content of a `<Show>`.
 * It calls the function of the app once per place and not in a render of the
 * component around it, so a ref that only this content reads has to reach it by
 * itself. On Vue the same page is written with a list, a slot and a condition.
 * After each step both must show the same, on the same elements.
 * `vue-parity.browser.test.ts` runs them in Chromium.
 */
import { contentPages } from './fixtures/content-pages'
import { compare } from './fixtures/two-sides'

beforeEach(() => {
  // Vue says that its <Suspense> is an experiment, and Pyreon reports what an <ErrorBoundary> took.
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

it.each(contentPages)('content of a Pyreon component, as on Vue: %s', (_name, open) => compare(open))
