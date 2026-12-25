import { type BrowserContext, chromium, expect, type Page, test } from '@playwright/test'
import { waitForHydration } from './hydration-barrier'

/**
 * One user signs in, their data goes through every package that can hold some,
 * they sign out, and the next user signs in: nothing of the first one is left
 * on the page, on disk or in memory. The app is `examples/fixtures/sign-out`,
 * a production build behind its own node server.
 */
const ADA = 'ada-7f3k9'
const BOB = 'bob-2m8q4'

/** Everything the page asked for so far has been answered. */
async function answered(page: Page): Promise<void> {
  await expect
    .poll(async () => (await page.request.get('/api/me')).json(), { timeout: 15_000 })
    .toEqual({ waiting: 0 })
  await page.waitForTimeout(300)
}

async function signIn(page: Page, name: string): Promise<void> {
  await page.getByTestId('name').fill(name)
  await page.getByTestId('sign-in').click()
  await expect(page.getByTestId('data')).toContainText(`${name}'s http`)
}

/** Opens the app as `name`, with something of theirs in every place. */
async function open(page: Page, name = ADA): Promise<void> {
  await page.goto('/login')
  await waitForHydration(page)
  // Set on this document only: a page that loads again loses it.
  await page.evaluate(() => Object.assign(window, { sameDocument: true }))
  await signIn(page, name)
}

const sameDocument = (page: Page) => page.evaluate(() => 'sameDocument' in window)

/** Where in the page or on disk `text` is still to be found. */
async function visible(page: Page, text: string): Promise<string[]> {
  const cookies = await page.context().cookies()
  const plain = cookies.flatMap((c) => [c.value, ...c.value.split('.').map((part) => Buffer.from(part, 'base64url').toString('latin1'))])
  const inPage = await page.evaluate(async (needle) => {
    const found: string[] = []
    const look = (place: string, value: string) => {
      if (value.includes(needle)) found.push(`${place}: ${value.slice(Math.max(0, value.indexOf(needle) - 60), value.indexOf(needle) + 60)}`)
    }
    look('html', document.documentElement.outerHTML)
    for (const field of document.querySelectorAll('input')) look('input', field.value)
    look('localStorage', JSON.stringify({ ...localStorage }))
    look('sessionStorage', JSON.stringify({ ...sessionStorage }))
    look('address', location.href + JSON.stringify(history.state))
    for (const name of await caches.keys()) look('cache', JSON.stringify((await (await caches.open(name)).keys()).map((r) => r.url)))

    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    for (const { name } of await indexedDB.databases()) {
      look('database name', name!)
      const db = await done(indexedDB.open(name!))
      for (const store of db.objectStoreNames) {
        const all = db.transaction(store).objectStore(store)
        const [keys, values] = await Promise.all([done(all.getAllKeys()), done(all.getAll())])
        const text = JSON.stringify([keys, values], (_, value) => (value instanceof Uint8Array ? new TextDecoder('latin1').decode(value) : value))
        look(`database ${name}/${store}`, text)
      }
      db.close()
    }

    return found
  }, text)

  return [...inPage, ...plain.filter((value) => value.includes(text)).map((value) => `cookie: ${value}`)]
}

/** The strings in the memory of the page that contain `text`, after a garbage collection. */
async function inMemory(page: Page, text: string): Promise<string[]> {
  const session = await page.context().newCDPSession(page)
  const chunks: string[] = []
  session.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => chunks.push(chunk))
  await session.send('HeapProfiler.enable')
  await session.send('HeapProfiler.collectGarbage')
  await session.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
  await session.detach()
  const { strings } = JSON.parse(chunks.join('')) as { strings: string[] }

  return strings.filter((s) => s.includes(text)).map((s) => s.slice(0, 200))
}

test('one user after the other in the same tab: nothing of the first is left, late answers included', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('data')).toContainText(`${ADA}'s database`)
  // The checks below find what is there: they see every place Ada's data is in.
  const before = (await visible(page, ADA)).join('\n')
  for (const place of ['html', 'localStorage', 'sessionStorage', 'database pyreon-storage', 'database plan', 'cookie']) expect(before).toContain(place)
  expect((await inMemory(page, ADA)).length).toBeGreaterThan(0)

  await page.getByTestId('late-work').click()
  await page.getByTestId('by-form').click()
  await expect(page.getByTestId('login-page')).toBeVisible()
  expect(await visible(page, ADA)).toEqual([])
  await signIn(page, BOB)
  await answered(page)

  expect(await visible(page, ADA)).toEqual([])
  expect(await inMemory(page, ADA)).toEqual([])
  expect(await sameDocument(page)).toBe(true)
  const data = page.getByTestId('data')
  for (const part of ['query', 'http', 'local', 'session', 'cookie', 'database', 'plan']) await expect(data).toContainText(`${BOB}'s ${part}`)
  await expect(page.getByTestId('header-name')).toHaveText(BOB)
  await expect(data).toContainText('theme: dark')
  await expect(data).toContainText('commands: Save')
})

for (const [how, way] of [
  ['by-form', 'a form'],
  ['by-action', 'an action called from a handler'],
  ['by-mutation', 'a mutation that navigates in onSuccess'],
  ['by-mutation-inside', 'a mutation that navigates itself'],
  ['by-request', "a request of the app's own, then a navigation"],
  ['by-reset', 'resetScope without await, then a navigation'],
  ['logout-link', 'a link to a page that ends the session'],
] as const) {
  test(`signed out by ${way}: the login page, nothing left, no error`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
    await open(page)
    await page.getByTestId('other-mutation').click()
    await page.getByTestId(how).click()
    await expect(page.getByTestId('login-page')).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
    await answered(page)
    expect(await visible(page, ADA)).toEqual([])
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toContain('dark')
    expect(errors).toEqual([])
    await signIn(page, BOB)
    expect(await visible(page, ADA)).toEqual([])
  })
}

test('signed out by a form without JavaScript: the next page that runs any clears what is stored', async ({ page }) => {
  await open(page)
  await page.route(/\.js(\?|$)/, (route) => route.abort())
  await page.goto('/')
  await page.getByTestId('logout-link').click()
  await expect(page.getByTestId('login-page')).toBeVisible()
  expect((await visible(page, ADA)).length).toBeGreaterThan(0)
  await page.unroute(/\.js(\?|$)/)
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.reload()
  await waitForHydration(page)
  expect(await visible(page, ADA)).toEqual([])
  // What the server wrote into this document is not the old user's: the page starts with it.
  await expect(page.getByTestId('notice')).toHaveText('From the server')
  expect(errors).toEqual([])
  await signIn(page, BOB)
  await page.reload()
  await waitForHydration(page)
  await expect(page.getByTestId('data')).toContainText(`${BOB}'s database`)
})

test('another tab of the same browser starts over', async ({ page, context }) => {
  await open(page)
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByTestId('data')).toContainText(`${ADA}'s http`)
  await page.getByTestId('by-form').click()
  await expect(page.getByTestId('login-page')).toBeVisible()
  await expect(other.getByTestId('login-page')).toBeVisible()
  expect(await visible(other, ADA)).toEqual([])
  expect(await inMemory(other, ADA)).toEqual([])
  await signIn(page, BOB)
  await other.goto('/')
  await expect(other.getByTestId('data')).toContainText(`${BOB}'s http`)
  expect([...(await visible(other, ADA)), ...(await visible(page, ADA))]).toEqual([])
})

const onDisk = (page: Page, key: string) => page.evaluate((name) => localStorage.getItem(name), key)

test('storage made at module level serves one user after the other', async ({ page, context }) => {
  await open(page)
  const buy = page.getByTestId('buy')
  await buy.click()
  await expect(page.getByTestId('basket')).toHaveText(`basket: ${ADA}, memo: ${ADA}'s memo`)
  // Before the debounced write of the memo.
  await page.getByTestId('by-form').click()
  await expect(page.getByTestId('login-page')).toBeVisible()
  await signIn(page, BOB)
  await expect(page.getByTestId('basket')).toHaveText('basket: , memo:')
  await buy.click()
  const bought = `basket: ${BOB}, memo: ${BOB}'s memo`
  await expect(page.getByTestId('basket')).toHaveText(bought)
  await expect.poll(() => onDisk(page, 'memo')).toContain(`${BOB}'s memo`)
  expect(await onDisk(page, 'basket')).toBe(JSON.stringify([BOB]))
  expect(await sameDocument(page)).toBe(true)
  await page.reload()
  await expect(page.getByTestId('basket')).toHaveText(bought)

  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByTestId('basket')).toHaveText(bought)
  await page.getByTestId('by-form').click()
  await expect(page.getByTestId('login-page')).toBeVisible()
  await expect(other.getByTestId('login-page')).toBeVisible()
  expect([await onDisk(page, 'basket'), await onDisk(page, 'memo')]).toEqual([null, null])
  await signIn(page, ADA)
  await other.goto('/')
  await expect(other.getByTestId('basket')).toHaveText('basket: , memo:')
  await buy.click()
  await expect(other.getByTestId('basket')).toHaveText(`basket: ${ADA}, memo: ${ADA}'s memo`)
  await other.reload()
  await expect(other.getByTestId('basket')).toHaveText(`basket: ${ADA}, memo: ${ADA}'s memo`)
  expect([...(await visible(page, BOB)), ...(await visible(other, BOB))]).toEqual([])
})

test('a mark the browser does not let go is acted on once, with two tabs open', async ({ page, context, baseURL }) => {
  await open(page)
  const other = await context.newPage()
  await other.goto('/login')
  await waitForHydration(other)
  let loads = 0
  other.on('load', () => loads++)
  // As another app on this host may set it: a page at `/login` sees it, and cannot delete it.
  await context.addCookies([{ name: 'pyreon_signed_out', value: 'elsewhere', domain: new URL(baseURL!).hostname, path: '/login' }])
  await page.goto('/login')
  await waitForHydration(page)
  expect(await onDisk(page, 'draft')).toBeNull()
  await expect.poll(() => loads).toBe(1)
  // Over Ada's session, which the mark of another app did not end: a sign-out as well, so the other tab loads once more.
  await signIn(page, BOB)
  await expect.poll(() => loads).toBe(2)
  for (const tab of [page, other]) {
    await tab.goto('/login')
    await waitForHydration(tab)
  }
  loads = 0
  await page.waitForTimeout(1_000)
  expect(await onDisk(page, 'draft')).toContain(`${BOB}'s local`)
  expect(loads).toBe(0)
})

/** How often `page` loads from now on. */
function loadsOf(page: Page): () => number {
  let loads = 0
  page.on('load', () => loads++)

  return () => loads
}

test('two tabs that sign out whenever they load, because nobody is signed in, load each other once at most', async ({ page, context }) => {
  const other = await context.newPage()
  const loads = [page, other].map(loadsOf)
  await Promise.all([page.goto('/guarded'), other.goto('/guarded')])
  await page.waitForTimeout(3_000)
  for (const tab of [page, other]) await expect(tab.getByTestId('guarded-page')).toHaveText('nobody')
  expect(Math.max(...loads.map((count) => count()))).toBeLessThanOrEqual(2)
})

test('the next user stays signed in when another tab hears only then that nobody was', async ({ page, context }) => {
  await open(page)
  const other = await context.newPage()
  await other.goto('/guarded')
  await expect(other.getByTestId('guarded-page')).toHaveText(`${ADA}'s guard`)
  let answer: (() => void) | undefined
  await other.route('**/api/me?part=guard', async (route) => {
    const response = await route.fetch()
    await new Promise<void>((resolve) => (answer = resolve))
    await route.fulfill({ response })
  })
  await page.getByTestId('by-form').click()
  await expect(page.getByTestId('login-page')).toBeVisible()
  await expect.poll(() => answer !== undefined).toBe(true)
  await signIn(page, BOB)
  const loads = loadsOf(page)
  answer!()
  await expect(other.getByTestId('guarded-page')).toHaveText('nobody')
  await page.waitForTimeout(500)
  await expect(page.getByTestId('data')).toContainText(`${BOB}'s http`)
  expect([await sameDocument(page), loads()]).toEqual([true, 0])
})

test('when a part of it fails, the next page is a document of its own', async ({ page }) => {
  await open(page)
  await page.evaluate(() => {
    IDBFactory.prototype.open = () => {
      throw new Error('refused')
    }
  })
  await page.getByTestId('by-form').click()
  await expect(page.getByTestId('login-page')).toBeVisible()
  await expect(page).toHaveURL(/\/login$/)
  expect(await sameDocument(page)).toBe(false)
  await waitForHydration(page)
  await signIn(page, BOB)
  await expect(page.getByTestId('data')).toContainText(`${BOB}'s database`)
  expect(await page.locator('html').innerText()).not.toContain(ADA)
})

test('two requests at once on the server: signing one visitor out leaves the page of the other as it is', async ({ browser }) => {
  const visitors = await Promise.all([browser.newContext(), browser.newContext()])
  const [ada, bob] = await Promise.all(visitors.map((context) => context.newPage()))
  await open(ada!, ADA)
  await open(bob!, BOB)
  const page = bob!.request.get('/')
  await ada!.request.get('/logout')
  expect(await (await page).text()).toContain(`${BOB}'s loader data`)
  await Promise.all(visitors.map((context: BrowserContext) => context.close()))
})

test('going back asks the server again when somebody else is signed in, in an app with a cookie of its own', async ({ page, context, baseURL }) => {
  const shown = page.getByTestId('own-cookie-page')
  const signInAs = (name: string) => context.addCookies([{ name: 'who', value: name, url: baseURL! }])
  await signInAs(ADA)
  for (const at of ['first', 'second']) {
    const answer = await page.goto(`/own-cookie?${at}`)
    // The label of zero, not that of its sessions: they say `no-store`.
    expect(answer!.headers()['cache-control']).toBe('private, no-cache')
    await expect(shown).toHaveText(`${ADA}'s own page`)
  }
  await signInAs(BOB)
  await page.goBack()
  await expect(page).toHaveURL(/first$/)
  await expect(shown).toHaveText(`${BOB}'s own page`)
  // And once nobody is: the page after it is still the one of the first user in the browser's cache.
  await context.clearCookies()
  await page.goForward()
  await expect(page).toHaveURL(/second$/)
  await expect(shown).toHaveText('Nobody is signed in')
  expect(await visible(page, ADA)).toEqual([])
})

test('a page the browser kept for its back button does not come back with the old user', async ({ baseURL }) => {
  // Playwright turns this browser feature off.
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--disable-back-forward-cache'] })
  try {
    const context = await browser.newContext({ baseURL: baseURL! })
    const page = await context.newPage()
    await open(page)
    await page.goto('/logout')
    await expect(page.getByTestId('login-page')).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('login-page')).toBeVisible()
    expect(await visible(page, ADA)).toEqual([])
  } finally {
    await browser.close()
  }
})

test('a provider that answers after "Back" to the app, a sign-out there and "Forward" signs nobody in', async ({ page }) => {
  const codes: (string | null)[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/provider/token')) codes.push(new URLSearchParams(request.postData() ?? '').get('code'))
  })
  const status = page.getByTestId('oidc-status')
  const next = page.getByRole('link', { name: 'Continue' })
  await page.goto('/oidc')
  await waitForHydration(page)
  await page.getByTestId('oidc-sign-in').click()
  await expect(next).toBeVisible()

  await page.goBack()
  await waitForHydration(page)
  await page.getByTestId('oidc-sign-out').click()
  await expect(status).toHaveText('signedOut')
  await page.goForward()
  await next.click()
  await expect(status).toHaveText('error unknown_flow')
  expect(codes).toEqual([])

  await page.getByTestId('oidc-sign-in').click()
  await expect(next).toBeVisible()
  const code = new URL((await next.getAttribute('href'))!).searchParams.get('code')
  await next.click()
  await expect(status).toHaveText('signedIn')
  expect(codes).toEqual([code])
})
