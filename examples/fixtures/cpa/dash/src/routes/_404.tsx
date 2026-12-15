import { useHead } from '@pyreon/head'
import { Link } from '@pyreon/zero/link'

// Rendered inside the layout, with HTTP 404, for a URL no route matches and
// for a loader that calls `throw notFound()`.
export default function NotFoundPage() {
  useHead({
    title: 'Page not found',
    meta: [{ name: 'robots', content: 'noindex' }],
  })

  return (
    <article>
      <h1>Page not found</h1>
      <p>The page you asked for does not exist.</p>
      <p>
        <Link href="/">Back to the home page</Link>
      </p>
    </article>
  )
}
