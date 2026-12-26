import { playwright } from '@vitest/browser-playwright'
import { defineBrowserConfig } from '@pyreon/vitest-config'

export default defineBrowserConfig(playwright(), {
  plugins: [
    {
      // The document that `src/tests/no-users.browser.test.ts` puts into a frame: a page that can be loaded again.
      name: 'account-page',
      configureServer({ middlewares }) {
        middlewares.use('/account-page', (request, response) => {
          const users = request.url?.includes('users=false') ? 'false' : 'undefined'
          response.setHeader('content-type', 'text/html')
          response.end(
            `<!doctype html><script>globalThis.__PYREON_USERS__ = ${users}</script><script type="module" src="/src/tests/fixtures/account-page.ts"></script>`,
          )
        })
      },
    },
  ],
})
