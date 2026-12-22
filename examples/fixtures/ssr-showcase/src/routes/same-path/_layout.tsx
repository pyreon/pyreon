import { RouterLink, RouterView } from '@pyreon/router'

/**
 * Layouts and index pages at ONE path, each with its own loader (e2e:
 * ssr-node). This layout has none on purpose: the data the server sends must
 * still reach the right one of the records below it.
 */
export function layout() {
  return (
    <div>
      <RouterLink to="/same-path" prefetch="none" data-testid="to-panel">Panel</RouterLink>{' '}
      <RouterLink to="/same-path/deep" prefetch="none" data-testid="to-deep">Deep</RouterLink>
      <RouterView />
    </div>
  )
}
