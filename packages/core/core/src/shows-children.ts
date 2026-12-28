/**
 * The mark of a component that shows its children as they are, whatever they are: a provider.
 *
 * It reads them once, and returns them, a function too: `<Provider>{user() ? <App /> : <Login />}</Provider>` compiles
 * to a function child, and only the renderer can follow it. A provider that calls it shows its first answer for ever.
 *
 * A layer that renders again (`@pyreon/react-compat`, `@pyreon/preact-compat`) hands it other children later. With the
 * mark it changes them in place, and the provider is set up once: the end of a `<RouterProvider>` is the end of its
 * router. Nothing else tells such a component from one that looks at its children first (`props.children ?? 'none'`),
 * which the layer has to mount again.
 */
export function _showsChildren<T>(component: T): T {
  ;(component as { __shows?: true }).__shows = true

  return component
}

/** Whether `type` has the mark of {@link _showsChildren}. */
export const _isShowingChildren = (type: unknown): boolean => (type as { __shows?: true }).__shows === true
