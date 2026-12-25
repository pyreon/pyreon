import { signal } from '@pyreon/reactivity'
import { _followSignOuts, _holdsUntil } from '@pyreon/reactivity/internal'
import { nativeCompat } from './compat-marker'
import { onUnmount } from './lifecycle'
import type { Props, VNodeChild } from './types'

export interface UserScopeProps extends Props {
  children?: VNodeChild
}

/**
 * The part of the page that belongs to the signed-in user. When
 * `resetScope('user')` runs, everything inside is unmounted first and built
 * again once the state is cleared, so no component keeps a value it read at
 * setup.
 *
 * Its page also follows a sign-out in another tab: it starts over. So put one
 * into the shell that every page has.
 *
 * `<RouterView>` takes the pages off by itself. Wrap what lives outside it
 * and shows the user: the app shell with its header, menu and dialogs. In
 * `@pyreon/zero` the app layout is wrapped already.
 *
 * @example
 * <RouterProvider router={router}>
 *   <UserScope>
 *     <Header />
 *     <RouterView />
 *   </UserScope>
 * </RouterProvider>
 */
function UserScope(props: UserScopeProps): VNodeChild {
  const shown = signal(true)
  _followSignOuts()
  // Until it is unmounted, and not only as long as something else holds `shown`: when nothing inside reads a signal,
  // and nobody kept what `mount()` returned, nothing does, and the page is still there.
  onUnmount(
    _holdsUntil(() => {
      shown.set(false)

      return () => shown.set(true)
    }, 'page'),
  )

  return () => (shown() ? (props.children ?? null) : null)
}

// Marked for the compat runtimes, which would otherwise wrap it: its cleanup
// belongs to Pyreon's own setup frame. The PURE form stays droppable.
const _UserScope = /* @__PURE__ */ nativeCompat(UserScope)
export { _UserScope as UserScope }
