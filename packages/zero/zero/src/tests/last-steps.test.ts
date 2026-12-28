// The `closeBundle` hooks of zero in watch mode, in real builds of a page with one script. What they do there with a whole
// app: `integration/ssg-failures-build.test.ts`.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { build, type InlineConfig, type Plugin } from 'vite'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { lastStepsPlugin } from '../last-steps'
import { seoPlugin } from '../seo'
import { zeroPlugin } from '../vite-plugin'
import { testCacheDir } from './vite-test-cache'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-last-steps-')))
afterAll(() => rmSync(root, { recursive: true, force: true }))
mkdirSync(join(root, 'src/routes'), { recursive: true })
writeFileSync(join(root, 'src/routes/index.js'), 'export default () => null\n')
writeFileSync(join(root, 'index.html'), '<script type="module" src="/src/page.js"></script>')
writeFileSync(join(root, 'src/page.js'), 'console.log(1)\n')

const configOf = (plugins: Plugin[]): InlineConfig => ({ root, configFile: false, cacheDir: testCacheDir(), logLevel: 'silent', plugins })

/** One watch build, and the message of its failure, without the colors that a terminal gets. */
async function watchOnce(plugins: Plugin[]): Promise<string | undefined> {
  const watched: InlineConfig = { ...configOf(plugins), build: { watch: { chokidar: { usePolling: true, interval: 50 } } } }
  const watcher = await build(watched)
  if (!('close' in watcher)) throw new Error('Vite returned no watcher')
  let failure: string | undefined
  const ended = new Promise<void>((done) => {
    watcher.on('event', (event) => {
      if (event.code === 'ERROR') failure = stripVTControlCharacters(event.error.message)
      if (event.code === 'END') done()
    })
  })
  await ended
  await watcher.close()

  return failure
}

/** Plugins that say when their `closeBundle` runs, in the places that those of zero have. */
function chain(ran: string[]): Plugin[] {
  const say = (name: string, more: Partial<Plugin> = {}, order?: 'post'): Plugin => {
    const handler = async (): Promise<void> => {
      await new Promise((done) => setTimeout(done, 5))
      ran.push(name)
    }

    return { name, closeBundle: order ? { order, sequential: true, handler } : handler, ...more }
  }

  return [
    say('pyreon-zero-summary', {}, 'post'),
    say('pyreon-zero-ssg', { enforce: 'post' }),
    say('pyreon-zero-ssr', { enforce: 'post' }),
    say('pyreon-zero-seo', { enforce: 'post' }, 'post'),
    say('pyreon-zero-content', { enforce: 'pre' }),
  ]
}

describe('the last steps of a build', () => {
  it('run in watch mode in the order that they have in a build, before the build ends', async () => {
    const [inABuild, watched]: [string[], string[]] = [[], []]
    await build(configOf([...chain(inABuild), lastStepsPlugin()]))
    const before: string[][] = []
    const end: Plugin = { name: 'test-end', enforce: 'post', writeBundle: { order: 'post', handler: () => void before.push([...watched]) } }
    await watchOnce([...chain(watched), lastStepsPlugin(), end])

    expect(inABuild).toEqual(['pyreon-zero-content', 'pyreon-zero-ssg', 'pyreon-zero-ssr', 'pyreon-zero-summary', 'pyreon-zero-seo'])
    expect(before).toEqual([inABuild])
    // Vite calls `closeBundle` as well: nothing runs twice.
    expect(watched).toEqual(inABuild)
  })

  it('run each time, when the same plugins are built, watched, and watched again', async () => {
    const ran: string[] = []
    const plugins = [...chain(ran), lastStepsPlugin()]
    await watchOnce(plugins)
    await watchOnce(plugins)
    await build(configOf(plugins))

    expect(ran).toHaveLength(15)
  })

  it('leave the hook of another package where it is', async () => {
    const ran: string[] = []
    const other: Plugin = { name: 'other', closeBundle: () => void ran.push('other') }
    await watchOnce([other, ...chain(ran), lastStepsPlugin()])
    await vi.waitFor(() => expect(ran.at(-1)).toBe('other'))

    expect(ran).toHaveLength(6)
  })

  it('make the build a failed one, with our own message and no stack', async () => {
    const failing = (message: string): Plugin => ({ name: 'pyreon-zero-failing', closeBundle: () => Promise.reject(new Error(message)) })

    const ours = await watchOnce([failing('[Pyreon] The page is missing.'), lastStepsPlugin()])
    expect(ours).toMatch(/\[Pyreon\] The page is missing\.$/)
    expect(ours?.match(/The page is missing/g)).toHaveLength(1)
    expect(await watchOnce([failing('of another kind'), lastStepsPlugin()])).toMatch(/of another kind\n\s+at /)
  })

  it("write the sitemap of an app's own `seoPlugin()` in a SPA", async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const seo = seoPlugin({ sitemap: { origin: 'https://example.com', useSsgPaths: true } })
    const written: boolean[] = []
    const end: Plugin = {
      name: 'test-end',
      enforce: 'post',
      writeBundle: { order: 'post', handler: () => void written.push(existsSync(join(root, 'dist/sitemap.xml'))) },
    }
    rmSync(join(root, 'dist'), { recursive: true, force: true })
    await watchOnce([zeroPlugin({ mode: 'spa' }), seo, end].flat())

    expect(written).toEqual([true])
    expect(readFileSync(join(root, 'dist/sitemap.xml'), 'utf8')).toContain('<loc>https://example.com')
  })
})
