// @vitest-environment happy-dom
/** In an app that comes from React, a body runs again with every state: a script loads once, and an image that is there stays. */
import { useState } from '@pyreon/react-compat'
import { jsx } from '@pyreon/react-compat/jsx-runtime'
import { type HookTableLayer, hookRow as row, runHookRow } from '@pyreon/test-utils/compat'
import { useImage } from '../image'
import { useScript } from '../script'

const layer = { useState, jsx } as unknown as HookTableLayer

const rows = [
  row('useScript', {
    use: (n, log) => useScript({ src: 'https://scripts.test/a.js', onLoad: () => log.push(`loaded ${n}`) }),
    read: (script) => [script.loaded(), script.pending()],
    act: (_, log) => {
      const scripts = document.head.querySelectorAll('script[src="https://scripts.test/a.js"]')
      log.push(`${scripts.length} in the page`)
      scripts[0]!.dispatchEvent(new Event('load'))
    },
    later: () => {},
    shown: [true, false],
    log: ['1 in the page', 'loaded 2'],
  }),
  row('useImage', {
    use: (n) => useImage({ src: 'https://images.test/a.png', alt: `run ${n}`, width: 2, height: n }),
    read: (image) => [image.loaded(), image.aspectRatio],
    act: (image) => image.handleLoad(),
    later: () => {},
    shown: [true, '2 / 3'],
  }),
]

describe('in a body that runs again', () => {
  it.each(rows)('%s', (_name, of) => runHookRow(layer, of))
})
