/** Starts the app of `streamed-page.fixture.ts` in the page of `streamed-page.browser.test.ts`. */
import { useRouter } from '@pyreon/router'
import { h } from '@pyreon/core'
import { startClient } from '@pyreon/server/client'
import { App, routes } from './streamed-page.fixture'

const page = globalThis as { go?: (path: string) => Promise<unknown>; hydrated?: boolean }

const Start = () => {
  const router = useRouter()
  page.go = (path) => router.push(path)

  return h(App, null)
}

startClient({ App: Start, routes })
page.hydrated = true
