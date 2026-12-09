import { useHead } from '@pyreon/head'
import { Link } from '@pyreon/zero/link'

// Rendered inside the layout, with HTTP 404, for a URL no route matches and
// for a loader that calls `throw notFound()` (see `posts/[id].tsx`).
export default function NotFoundPage() {
  useHead({
    title: 'Page not found — Zero',
    meta: [{ name: 'robots', content: 'noindex' }],
  })

  return (
    <div class="error-page">
      <div class="error-code">404</div>
      <h1>Page not found</h1>
      <p style="color: var(--c-text-secondary); max-width: 480px;">
        The page you asked for does not exist.
      </p>

      <Link
        href="/"
        class="btn btn-primary"
        style="margin-top: var(--space-md);"
      >
        Back to Home
      </Link>
    </div>
  )
}
