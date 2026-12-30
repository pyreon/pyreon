import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { emitFontDescriptorModule, emitFontFaceStylesheet, fontMetaOf } from './font-import-helpers'

// ─── `?font` import plugin ──────────────────────────────────────────────────
//
// `import display from './fonts/display-bold.woff2?font'` gives a typed
// `FontDescriptor`, and the matching `@font-face` rule goes into the CSS of the
// chunk that imports it:
//
//   return <h1 style={{ fontFamily: display.family }}>Hero</h1>
//
// Family, weight and style come from the name of the file (`display-bold`,
// `inter-700-italic`); the query overrides them (`?font&family=Display`).
// `usePreloadFont(display)` takes the descriptor, so the preload link and the
// rule always name the same file.
//
// The plugin makes two modules out of the font file, and Vite does the rest:
//
//   display-bold.woff2?font                       the descriptor
//   display-bold.woff2?font-face&…&lang.css       a stylesheet with the rule
//
// Both name the font file itself, as `?url` in JavaScript and as `url()` in the
// stylesheet. Vite writes the file and its address: hashed in the build, below
// `base` (a path, a CDN, `./`), the same in the browser and on the server. The
// second name ends with `.css`, which is how Vite knows a stylesheet, and holds
// all that the rule needs, so nothing is kept between the two.

/** Per-font config — most fields auto-inferred; overrides via query params. */
export interface FontDescriptor {
  /**
   * The CSS `font-family` name. Auto-extracted from the filename
   * (`display-bold.woff2` → `'display-bold'`). Override via
   * `?font&family=DisplayBold`.
   */
  family: string
  /**
   * The address of the font file, below the app's `base`:
   * `/assets/<name>-<hash>.<ext>` in production, the path of the source file in
   * dev. A font of the `public` folder keeps its address.
   */
  src: string
  /**
   * `font-weight`. Auto-extracted from numeric filename suffix
   * (`inter-700.woff2` → `700`). Default `400`. Override via
   * `?font&weight=700`.
   */
  weight: number
  /**
   * `font-style`. Auto-extracted from filename (`-italic` → `'italic'`).
   * Default `'normal'`. Override via `?font&style=italic`.
   */
  style: 'normal' | 'italic' | 'oblique'
  /**
   * `font-display` value applied to the auto-generated `@font-face`.
   * Default `'swap'` (matches `fontPlugin`'s convention — no FOIT).
   */
  display: 'auto' | 'block' | 'swap' | 'fallback' | 'optional'
  /**
   * MIME type — passed straight to `usePreloadFont(descriptor)` so the
   * preload `<link type=...>` matches. Inferred from extension.
   */
  type: string
  /**
   * The `@font-face` rule of this font, for a document that the app's CSS does
   * not reach (an iframe, a shadow root, an email).
   */
  fontFace: string
}

/**
 * Plugin config. Currently empty — all per-file options are passed
 * via query params on the `?font` import. Reserved as an extension
 * point for future global defaults (e.g. a global `display` override).
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface FontImportPluginConfig {}

/** The descriptor: `font` in the query of a font file. */
const FONT = /\.(?:woff2?|ttf|otf|eot)\?(?:.*&)?font(?:[&=]|$)/i
/** Its stylesheet, named by `emitFontDescriptorModule`. */
const FONT_FACE = /\.(?:woff2?|ttf|otf|eot)\?font-face&.*\blang\.css$/i

/**
 * Vite plugin for `import x from './path.woff2?font'`: the import gives a
 * `FontDescriptor`, and its `@font-face` rule is part of the app's CSS.
 *
 * `zero()` adds it by itself. `zero({ font: false })` leaves it out, together
 * with `fontPlugin`.
 *
 * @example
 * import display from './fonts/display-bold.woff2?font'
 * import display700 from './fonts/inter.woff2?font&family=Inter&weight=700'
 */
export function fontImportPlugin(config: FontImportPluginConfig = {}): Plugin {
  let publicDir = ''

  // Empty-object config today — reserved for future global defaults.
  void config

  return {
    name: 'pyreon-zero-font-import',
    // Before Vite's own rule for font files, which gives the address as a string.
    enforce: 'pre',

    configResolved(resolved) {
      publicDir = resolved.publicDir
    },

    load: {
      filter: { id: [FONT, FONT_FACE] },
      handler(id) {
        const isStylesheet = FONT_FACE.test(id)
        if (!isStylesheet && !FONT.test(id)) return null

        const [file = '', query = ''] = id.split('?')
        const meta = fontMetaOf(file, query)
        // Vite has resolved the import: a file of the `public` folder keeps its address from the root.
        const isPublic = publicDir !== '' && file.startsWith('/') && existsSync(join(publicDir, file))

        return isStylesheet
          ? { code: emitFontFaceStylesheet(file, isPublic, meta), map: null }
          : { code: emitFontDescriptorModule(file, isPublic, meta), map: null, moduleType: 'js' }
      },
    },
  }
}
