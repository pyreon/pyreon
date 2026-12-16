/**
 * The router's ONE reporter for a navigation zero starts and nobody awaits
 * (a `<Link>` click, a locale switch, a `<Form>` redirect or revalidate): the
 * router's `onError`, else the console, once per error. A rejected `push()`
 * goes here, never to an unhandled rejection (#5143).
 */
export function reportNavigationFailure(router: unknown, error: unknown, path: string): void {
  const reporter = router as { _reportFailure?: (error: unknown, path: string) => void } | null | undefined
  reporter?._reportFailure?.(error, path)
}
