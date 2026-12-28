/** Helpers that the tests of other packages use, each checked for what those tests take for granted. */
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appCode } from '../app-code'
import { loadStreamed } from '../load-streamed'
import { renderCounter, settle } from '../render-counter'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('loadStreamed', () => {
  it('runs the scripts of the page in order, each as the current one', () => {
    const seen = ((globalThis as { seen?: unknown[] }).seen = [])
    const script = (id: string) => `<script id="${id}">seen.push([document.currentScript.id, document.querySelectorAll('p').length])</script>`
    const host = loadStreamed(`<p>a</p>${script('one')}<p>b</p>${script('two')}`)

    expect(seen).toEqual([
      ['one', 2],
      ['two', 2],
    ])
    expect(host.parentNode).toBe(document.body)
    expect(host.querySelectorAll('script')).toHaveLength(2)
    expect(Object.hasOwn(document, 'currentScript')).toBe(false)
    delete (globalThis as { seen?: unknown[] }).seen
  })
})

describe('renderCounter', () => {
  it('counts, starts over, and ends a loop', () => {
    const counter = renderCounter(2)
    counter.hit()
    counter.hit()
    expect(counter.count()).toBe(2)
    expect(counter.hit).toThrow('rendered more than 2 times')
    counter.reset()
    expect(counter.count()).toBe(0)
    expect(counter.hit).not.toThrow()
  })

  it('settle() lets work run that queues more work', async () => {
    const done = vi.fn()
    setTimeout(() => setTimeout(done, 0), 0)
    await settle()
    expect(done).toHaveBeenCalledTimes(1)
  })
})

describe('appCode', () => {
  it('is what the bundler keeps of the app, without the packages it imports', async () => {
    const code = await appCode(`import { h } from '@pyreon/core'\nconst unused = () => 'gone'\nconsole.log(h('p', null, 'app'))`)
    expect(code).toContain('app')
    expect(code).toMatch(/from\s*["']@pyreon\/core["']/)
    expect(code).not.toContain('gone')
  })

  it('takes a file by its absolute path, and of it what the app uses', async () => {
    const file = join(import.meta.dirname, '../render-counter.ts')
    const code = await appCode(`import { renderCounter } from ${JSON.stringify(file)}\nconsole.log(renderCounter(3))`)
    expect(code).toContain('rendered more than')
    expect(code).not.toContain('setTimeout')
  })
})
