import { routes } from 'virtual:zero/routes'
import { createServer, seoMiddleware } from '@pyreon/zero/server'

const origin = 'https://site.example'

export default createServer({
  routes,
  middleware: [
    seoMiddleware({
      sitemap: { origin, exclude: ['/drafts'], hreflang: { locales: ['en', 'de'], defaultLocale: 'en' } },
      robots: { sitemap: `${origin}/sitemap.xml` },
      rss: { title: 'Feed', origin, items: [{ title: 'About', link: '/about' }] },
    }),
    // The app's own answer for a path with an extension. `own.txt` is a file of the app.
    ({ url }) =>
      /\/(feed\.json|own\.txt)$/.test(url.pathname)
        ? new Response('"from middleware"', { headers: { 'Content-Type': 'application/json' } })
        : undefined,
  ],
})
