/**
 * Real-Chromium lock for the page side of an Android `<WebView>` `blob:`
 * download (#4945).
 *
 * The Android host cannot read a `blob:` URL itself; scripts it evaluates in
 * the page do, and hand the bytes over a JS bridge in chunks. They used to read
 * it with `fetch(blobUrl)`, which a page Content-Security-Policy of
 * `connect-src 'self'` refuses (`blob:` is its own scheme, not 'self'): the
 * download was dropped with only a log line. The scripts now keep the Blob
 * itself from `URL.createObjectURL` and read it with `FileReader`, which no CSP
 * directive governs; a blob they could not keep still fails, but says it was the
 * page's CSP, and the host reports that to `onError`.
 *
 * The scripts live in the Kotlin runtime (`PyreonWebChromePolicy.kt`, as raw
 * strings) and run inside Android WebView, which is Chromium; this suite lifts
 * them out of that file and runs them in a same-origin frame that carries the
 * issue's policy. The host evaluates them with `evaluateJavascript`, which the
 * page's `script-src` does not apply to; here they are inline scripts, so the
 * frame's policy allows `'unsafe-inline'` scripts and nothing else that
 * matters: `connect-src 'self'` is the directive under test. The bridge is a
 * fake that records what the host would receive.
 *
 * Bisect (2026-12-01): with the Blob registry disabled in the shim (the
 * `R.get(h)` early return removed, which is the old fetch-at-click read), "a
 * blob: export under connect-src 'self' reaches the host" fails: the transfer
 * ends with the CSP error instead of the file.
 */
import policy from '../../native/kotlin-webview-host/com/pyreon/runtime/PyreonWebChromePolicy.kt?raw'
import { afterEach, describe, expect, it, vi } from 'vitest'

function script(name: string): string {
  const match = new RegExp(`const val ${name} = """([\\s\\S]*?)"""`).exec(policy)
  if (!match?.[1]) throw new Error(`${name} not found in PyreonWebChromePolicy.kt`)
  return match[1]
}

const SHIM = script('PYREON_WEBVIEW_DOWNLOAD_SHIM_JS')
const FETCH = script('PYREON_WEBVIEW_DOWNLOAD_FETCH_JS')

type BridgeEvent =
  | { kind: 'intent'; token: string; href: string; name: string | null }
  | { kind: 'chunk'; id: string; b64: string }
  | { kind: 'done'; id: string; type: string; error: string | null; reason: string | null }

interface Harness {
  win: Window & Record<string, unknown>
  events: BridgeEvent[]
  /** Run [code] in the frame as an inline script (the page, or the host's evaluateJavascript). */
  run: (code: string) => void
}

const CSP = "default-src 'self'; script-src 'unsafe-inline'; connect-src 'self'"

// The fake bridge, and the user activation a tap would give (the shim only
// reads links the user activated).
const BRIDGE =
  'window.__pyreonNative={' +
  "downloadIntent:function(t,h,d){parent.__shimEvents.push({kind:'intent',token:t,href:h,name:d})}," +
  "downloadChunk:function(t,i,b){parent.__shimEvents.push({kind:'chunk',id:i,b64:b});return true}," +
  "downloadDone:function(t,i,ty,e,r){parent.__shimEvents.push({kind:'done',id:i,type:ty,error:e,reason:r})}};" +
  "Object.defineProperty(navigator,'userActivation',{value:{isActive:true}});"

const frames: HTMLIFrameElement[] = []

afterEach(() => {
  for (const f of frames.splice(0)) f.remove()
})

/** A same-origin page under the issue's CSP, with the shim installed after [early] ran (keeping at most [keep] Blobs / [bytes] bytes). */
async function page(early = '', keep = 32, bytes = 1 << 28): Promise<Harness> {
  const events: BridgeEvent[] = []
  ;(window as unknown as Record<string, unknown>).__shimEvents = events
  const frame = document.createElement('iframe')
  frame.srcdoc =
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="${CSP}">` +
    `<script>${BRIDGE}${early}</` +
    `script><script>${SHIM}(window.__pyreonNative,"tok",${keep},${bytes});</` +
    'script><body></body>'
  const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
  document.body.appendChild(frame)
  frames.push(frame)
  await loaded
  const win = frame.contentWindow as Window & Record<string, unknown>
  const doc = frame.contentDocument as Document

  return {
    win,
    events,
    run(code) {
      const s = doc.createElement('script')
      s.textContent = code
      doc.body.appendChild(s)
    },
  }
}

/** The export snippet every "Download CSV" button has: a detached link, revoked right after the click. */
const exportSnippet = (urlExpr: string, name: string): string =>
  `(function(){var u=${urlExpr};var a=document.createElement('a');a.href=u;a.download=${JSON.stringify(name)};` +
  // A real download in the test browser is not wanted: the host's listener is what runs on Android.
  "a.addEventListener('click',function(e){e.preventDefault()});a.click();URL.revokeObjectURL(u);})()"

/** The host's transfer of [href] as download "1", in [chunk]-byte pieces, at most [max] bytes. */
const transfer = (href: string, chunk = 4, max = 1 << 20): string =>
  `${FETCH}(window.__pyreonNative,"tok","1",${JSON.stringify(href)},${chunk},${max});`

async function done(h: Harness): Promise<Extract<BridgeEvent, { kind: 'done' }>> {
  await vi.waitFor(() => expect(h.events.some((e) => e.kind === 'done')).toBe(true), { timeout: 5_000 })

  return h.events.find((e) => e.kind === 'done') as Extract<BridgeEvent, { kind: 'done' }>
}

function intentFor(h: Harness, name: string): string {
  const intent = h.events.find((e) => e.kind === 'intent' && e.name === name)
  if (!intent || intent.kind !== 'intent') throw new Error(`no download intent for ${name}: ${JSON.stringify(h.events)}`)

  return intent.href
}

describe('Android <WebView> blob: download scripts under a restrictive CSP (#4945)', () => {
  it("the page's CSP really refuses fetch(blob:) here (what dropped the download)", async () => {
    const h = await page()
    h.run(
      "window.__plain=fetch(URL.createObjectURL(new Blob(['x']))).then(function(){return 'read'},function(e){return 'refused: '+e.message})",
    )
    expect(await (h.win.__plain as Promise<string>)).toMatch(/^refused/)
  })

  it("a blob: export under connect-src 'self' reaches the host, chunked, after the page revoked it", async () => {
    const h = await page()
    h.run(exportSnippet("URL.createObjectURL(new Blob(['a,b\\n1,2\\n3'],{type:'text/csv'}))", 'export.csv'))
    const href = intentFor(h, 'export.csv')
    expect(href.startsWith('blob:')).toBe(true)
    h.run(transfer(href))
    const end = await done(h)
    expect(end.error).toBeNull()
    expect(end.reason).toBeNull()
    expect(end.type).toBe('text/csv')
    // 9 bytes in 4-byte pieces.
    const chunks = h.events.flatMap((e) => (e.kind === 'chunk' ? [atob(e.b64)] : []))
    expect(chunks).toEqual(['a,b\n', '1,2\n', '3'])
  })

  it('a blob the shim never saw minted fails, and the reason names the CSP', async () => {
    // Minted before the shim was installed: only fetch could read it, and the CSP refuses that.
    const h = await page("window.__early=URL.createObjectURL(new Blob(['x'],{type:'text/plain'}));")
    h.run(exportSnippet('window.__early', 'early.txt'))
    h.run(transfer(intentFor(h, 'early.txt')))
    const end = await done(h)
    expect(end.error).toMatch(/Content-Security-Policy/)
    expect(end.error).toMatch(/connect-src/)
    expect(end.reason).toBe('csp')
    expect(h.events.some((e) => e.kind === 'chunk')).toBe(false)
  })

  it('a blob over the size cap fails with the cap, before any chunk', async () => {
    const h = await page()
    h.run(exportSnippet("URL.createObjectURL(new Blob(['abcd']))", 'big.bin'))
    h.run(transfer(intentFor(h, 'big.bin'), 4, 3))
    const end = await done(h)
    expect(end.error).toBe('larger than 3 bytes')
    expect(end.reason).toBe('too-large')
    expect(h.events.some((e) => e.kind === 'chunk')).toBe(false)
  })

  it('a URL the page revoked before any click is not readable (the registry follows revocation)', async () => {
    const h = await page()
    h.run("window.__gone=URL.createObjectURL(new Blob(['x']));URL.revokeObjectURL(window.__gone);")
    h.run(transfer(h.win.__gone as string))
    const end = await done(h)
    expect(end.error).not.toBeNull()
    expect(end.reason).not.toBeNull()
  })

  // Leak class C (#4957): a revocation the wrapper never sees must not retain Blobs until navigation.
  it('keeps at most K Blobs, evicting the oldest; an evicted one fails through the CSP like an unseen one', async () => {
    const h = await page('', 2)
    h.run("window.__u=[1,2,3].map(function(i){return URL.createObjectURL(new Blob(['b'+i]))})")
    const urls = h.win.__u as string[]
    h.run(exportSnippet(JSON.stringify(urls[2]), 'newest.txt'))
    h.run(transfer(intentFor(h, 'newest.txt')))
    expect((await done(h)).error).toBeNull()
    h.events.length = 0
    h.run(exportSnippet(JSON.stringify(urls[0]), 'oldest.txt'))
    h.run(transfer(intentFor(h, 'oldest.txt')))
    expect((await done(h)).reason).toBe('csp')
  })

  it('keeps at most Z bytes in total, and never a Blob larger than that', async () => {
    const h = await page('', 32, 4)
    h.run("window.__a=URL.createObjectURL(new Blob(['abc']));window.__b=URL.createObjectURL(new Blob(['de']));window.__big=URL.createObjectURL(new Blob(['12345']))")
    // 3 + 2 > 4: the older is evicted; 5 > 4 is never kept.
    for (const [name, key, reason] of [['a', '__a', 'csp'], ['b', '__b', null], ['big', '__big', 'csp']] as const) {
      h.events.length = 0
      h.run(exportSnippet(`window.${key}`, `${name}.txt`))
      h.run(transfer(intentFor(h, `${name}.txt`), 4, 1 << 20))
      expect((await done(h)).reason, name).toBe(reason)
    }
  })
})
