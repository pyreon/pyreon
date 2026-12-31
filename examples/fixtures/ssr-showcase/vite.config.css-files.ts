import { resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

/**
 * A small static site of its own (`css-files/`) with `ssg: { cssMode: 'asset' }`:
 * the rules and the variables of the theme are in files, and no page has an
 * inline style. Built a second time with `--base http://127.0.0.1:<port>/`, so
 * that the files are on another origin than the page. Driven by
 * `e2e/ssg-css-files.spec.ts`.
 */
export default defineConfig({
  root: resolve(import.meta.dirname, 'css-files'),
  plugins: [pyreon(), zero({ mode: 'ssg', ssg: { cssMode: 'asset', paths: ['/', '/night', '/plain'] } })],
  resolve: { conditions: ['bun'] },
})
