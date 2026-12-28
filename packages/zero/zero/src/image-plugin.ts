import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, extname, join, posix } from 'node:path'
import type { Plugin } from 'vite'
import {
  generatePlaceholder,
  imageMetadataFromBuffer,
  processImage,
  removeAbandonedWrites,
  resolvePlaceholder,
  resolveQuality,
  type ImageMetadata,
} from './image-processing'
import { isRelativeBase } from './config'
import { joinBase } from './join-base'

// ─── Image processing Vite plugin ──────────────────────────────────────────
//
// Processes images at build time:
// - Generates multiple sizes for responsive srcset
// - Converts to modern formats (WebP by default; AVIF when `formats` lists it)
// - Creates tiny blur placeholders (base64 inline)
// - Outputs optimized images to the build directory
//
// Usage in code:
//   import heroImg from "./hero.jpg?optimize"
//   // → ProcessedImage { src, srcset, width, height, placeholder }
//
// Type the `?optimize` / `?component` / `?raw` imports out of the box —
// add ONE line to a tsconfig-covered `.d.ts` (e.g. `src/env.d.ts`):
//   /// <reference types="@pyreon/zero/image-types" />
// (ships the ambient `declare module "*?optimize"` etc. — reuses this
//  module's own `ProcessedImage`, so it never drifts.)
//
// Or use the component helper:
//   import { Image } from "@pyreon/zero/image"
//   <Image src="/hero.jpg" width={1920} height={1080} optimize />

/**
 * CDN provider: gives the URL of `src` at the CDN for one width and format, or null to use local processing for this image.
 *
 * `src` is the path of the original image in your deployed app, for the CDN to fetch: `/photos/a.jpg` for a file in `public/`,
 * `/assets/img/hero-1a2b3c4d.jpg` for an imported one, which the build puts there. It starts with `/` and does not have the
 * app's base, because a CDN prefix usually stands in front of it. `base` is there for a service that reads from your site.
 */
export type ImageCdnProvider = (src: string, opts: {
  width: number
  quality: number
  format: ImageFormat
  /** Vite's base (`/`, `/blog/` or a full URL). */
  base: string
}) => string | null

/** Built-in CDN providers. */
export const cdnProviders = {
  /** Cloudinary: `https://res.cloudinary.com/{cloud}/image/upload/...` */
  cloudinary: (cloudName: string): ImageCdnProvider => (src, { width, quality, format }) =>
    `https://res.cloudinary.com/${cloudName}/image/upload/w_${width},q_${quality},f_${format}${src}`,

  /** Imgix: `https://{domain}.imgix.net/...?w=...&q=...&fm=...` */
  imgix: (domain: string): ImageCdnProvider => (src, { width, quality, format }) =>
    `https://${domain}.imgix.net${src}?w=${width}&q=${quality}&fm=${format}&auto=format`,

  /** Vercel Image Optimization: `/_vercel/image?url=...&w=...&q=...`. It reads the image from your site. */
  vercel: (): ImageCdnProvider => (src, { width, quality, base }) =>
    `/_vercel/image?url=${encodeURIComponent(joinBase(base, src))}&w=${width}&q=${quality}`,

  /** Bunny CDN: `https://{pullZone}.b-cdn.net/...?width=...&quality=...` */
  bunny: (pullZone: string): ImageCdnProvider => (src, { width, quality }) =>
    `https://${pullZone}.b-cdn.net${src}?width=${width}&quality=${quality}`,
} as const

/**
 * Placeholder generation strategy.
 *
 * - `'blur'` — tiny downscaled + blurred WebP data URI (a few hundred bytes).
 *   The richest preview; faithfully previews the image's content.
 * - `'color'` — the image's dominant colour as a ~200-byte flat SVG data
 *   URI. Constant size regardless of source complexity (a blurred WebP
 *   grows with image content; this doesn't), zero decode, instant paint,
 *   zero layout shift. For real photos it's far smaller than `'blur'`; for
 *   trivial/solid sources `'blur'` can be the smaller of the two. Best when
 *   you want a clean solid backdrop rather than a blurry preview.
 * - `'none'` — no placeholder (`placeholder: ''`). Skips all placeholder work.
 */
export type PlaceholderStrategy = 'blur' | 'color' | 'none'

/** Quality per output format (1-100), or a single number applied to all. */
export type ImageQuality = number | Partial<Record<ImageFormat, number>>

/** SVG processing options for ?component imports. */
export interface SvgOptions {
  /** Replace fill/stroke with currentColor. Default: true */
  currentColor?: boolean
  /** Default size (width/height). */
  defaultSize?: number
}

export interface ImagePluginConfig {
  /** Output directory for processed images. Default: "assets/img" */
  outDir?: string
  /** Default widths for responsive images. Default: [640, 1024, 1920] */
  widths?: number[]
  /** Output formats. Default: ["webp"] */
  formats?: ImageFormat[]
  /**
   * Quality for lossy formats (1-100). Default: 80.
   *
   * Accepts a single number applied to every format, OR a per-format map so
   * you can tune each codec independently — AVIF tolerates a much lower
   * number than WebP/JPEG for the same perceived quality:
   *
   * ```ts
   * imagePlugin({ formats: ['avif', 'webp'], quality: { avif: 55, webp: 75 } })
   * ```
   *
   * Formats omitted from the map fall back to 80.
   */
  quality?: ImageQuality
  /** Blur placeholder size in px (only used by the `'blur'` strategy). Default: 16 */
  placeholderSize?: number
  /** Placeholder strategy. Default: `"blur"`. See {@link PlaceholderStrategy}. */
  placeholder?: PlaceholderStrategy
  /** File patterns to process. Default: /\.(jpe?g|png|webp|avif)$/i */
  include?: RegExp
  /**
   * CDN provider for URL rewriting. When set, a build does not process images
   * locally: it ships the original, and the page asks the CDN for the sizes and
   * formats. In dev the page gets the image itself, which no CDN has yet.
   *
   * @example
   * ```ts
   * imagePlugin({ cdn: cdnProviders.cloudinary('my-cloud') })
   * imagePlugin({ cdn: cdnProviders.vercel() })
   * ```
   */
  cdn?: ImageCdnProvider
  /**
   * SVG processing options. Enables `?component` import for inline SVGs.
   *
   * @example
   * ```tsx
   * import Logo from './logo.svg?component'
   * <Logo width={24} class="text-primary" />
   * ```
   */
  svg?: SvgOptions | boolean
}

export type ImageFormat = 'webp' | 'avif' | 'jpeg' | 'png'

/** Per-format source set for <picture> <source> elements. */
export interface FormatSource {
  /** MIME type. e.g. "image/webp", "image/avif" */
  type: string
  /** srcset string for this format. e.g. "/img-640.webp 640w, /img-1920.webp 1920w" */
  srcset: string
}

export interface ProcessedImage {
  /** Fallback source path (last format, largest width). */
  src: string
  /** Fallback srcset string (last format). */
  srcset: string
  /** Intrinsic width. */
  width: number
  /** Intrinsic height. */
  height: number
  /** Base64 blur placeholder data URI. */
  placeholder: string
  /** Per-format source sets for <picture> element. Ordered by priority (best format first). */
  formats: FormatSource[]
  /** Flat list of all sources. */
  sources: Array<{ src: string; width: number; format: string }>
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|avif)$/i

/**
 * Emit the descriptor as the module's default export with `toString()`,
 * `Symbol.toPrimitive` and `valueOf` overrides returning the URL.
 *
 * This is the **compatibility guardrail** for the bi-modal `<Image>` design.
 * Without it, code that does `<img src={imageImport}>` would render
 * `[object Object]` because attribute serialization stringifies via the
 * runtime's normal path. With it, descriptors **coerce to their URL** in
 * any string context (template literals, attribute values, `String(x)`,
 * `${x}`) so third-party components and pasted snippets keep working
 * unchanged. The descriptor still carries its rich shape — `<Image>`
 * reads `width` / `height` / `srcset` / `placeholder` off it directly,
 * and consumers can still spread it. Frozen to prevent accidental
 * mutation in the shared module-level descriptor.
 *
 * Emitted inline (no shared runtime import) to keep the per-image
 * payload at ~120 bytes — three property defs over the JSON.
 */
function emitDescriptor(d: ProcessedImage): string {
  return `const _d = ${JSON.stringify(d)};
const _s = () => _d.src;
Object.defineProperty(_d, 'toString', { value: _s });
Object.defineProperty(_d, 'valueOf', { value: _s });
Object.defineProperty(_d, Symbol.toPrimitive, { value: _s });
export default Object.freeze(_d);`
}

/**
 * Zero image processing Vite plugin.
 *
 * Transforms image imports with query params into optimized responsive images:
 *
 * @example
 * // vite.config.ts
 * import { imagePlugin } from "@pyreon/zero/image-plugin"
 *
 * export default {
 *   plugins: [
 *     pyreon(),
 *     zero(),
 *     imagePlugin({ widths: [480, 960, 1440], quality: 85 }),
 *   ],
 * }
 *
 * @example
 * // In a component — import with ?optimize
 * import hero from "./images/hero.jpg?optimize"
 * // hero = { src, srcset, width, height, placeholder }
 *
 * <Image {...hero} alt="Hero" priority />
 */
export function imagePlugin(config: ImagePluginConfig = {}): Plugin {
  const defaultWidths = config.widths ?? [640, 1024, 1920]
  const defaultFormats = config.formats ?? ['webp']
  const qualityFor = resolveQuality(config.quality)
  const placeholderSize = config.placeholderSize ?? 16
  const placeholderStrategy = resolvePlaceholder(config.placeholder ?? 'blur')
  const outSubDir = config.outDir ?? 'assets/img'
  const include = config.include ?? IMAGE_EXT_RE
  const cdn = config.cdn
  const svgOpts: SvgOptions | false = config.svg === true
    ? { currentColor: true }
    : config.svg === false || config.svg === undefined
      ? false
      : config.svg

  let root = ''
  let isBuild = false
  let base = '/'
  const cacheDir = () => join(root, 'node_modules', '.cache', 'pyreon-zero-images')

  return {
    name: 'pyreon-zero-images',
    enforce: 'pre',

    configResolved(resolvedConfig) {
      root = resolvedConfig.root
      isBuild = resolvedConfig.command === 'build'
      base = resolvedConfig.base
    },

    async buildStart() {
      if (isBuild) await removeAbandonedWrites(cacheDir())
    },

    async resolveId(id, importer) {
      const isSvgComponent =
        svgOpts && id.includes('?component') && id.split('?')[0]!.endsWith('.svg')
      const isOptimize =
        id.includes('?optimize') && include.test(id.split('?')[0]!)
      if (!isSvgComponent && !isOptimize) return null

      // Resolve the bare specifier to an ABSOLUTE fs path the way Vite
      // resolves `?url` — importer-relative + alias-aware. The old code
      // embedded the raw unresolved id, so `load()` had to guess: a
      // relative `./img.png?optimize` resolved against cwd (≠ the
      // importer's dir → ENOENT), and an aliased `~/x.png?optimize`
      // arrived already-absolute and got `join(root,'public',…)`-doubled.
      // `this.resolve` (skipSelf so we don't recurse into our own
      // resolveId) handles relative + aliases + extensions. A public-dir
      // web path (`/foo.png?optimize`) doesn't resolve to a module →
      // null → keep the original id so load()'s public/ fallback applies.
      const qIdx = id.indexOf('?')
      const bare = qIdx === -1 ? id : id.slice(0, qIdx)
      const query = qIdx === -1 ? '' : id.slice(qIdx)
      const resolved = await this.resolve(bare, importer, { skipSelf: true })
      const carried = resolved ? `${resolved.id}${query}` : id

      if (isSvgComponent) return `\0virtual:zero-svg:${carried}`

      return `\0virtual:zero-image:${carried}`
    },

    async load(id) {
      // SVG component loading
      if (id.startsWith('\0virtual:zero-svg:')) {
        const rawPath = id.replace('\0virtual:zero-svg:', '').split('?')[0] ?? id
        // resolveId now carries an absolute fs path for relative/aliased
        // imports → trust it if it exists. Only a public-dir web path
        // (`/logo.svg`, unresolved) falls back to root-join.
        const absPath = existsSync(rawPath)
          ? rawPath
          : rawPath.startsWith('/')
            ? join(root, rawPath)
            : rawPath
        if (!existsSync(absPath)) return null

        let svg = await readFile(absPath, 'utf-8')

        // Replace fill/stroke with currentColor
        if (svgOpts && (svgOpts as SvgOptions).currentColor !== false) {
          svg = svg
            .replace(/fill="(?!none)[^"]*"/g, 'fill="currentColor"')
            .replace(/stroke="(?!none)[^"]*"/g, 'stroke="currentColor"')
        }

        // Add default size from config
        const defaultSize = svgOpts && (svgOpts as SvgOptions).defaultSize
        if (defaultSize && !svg.includes('width=')) {
          svg = svg.replace('<svg', `<svg width="${defaultSize}" height="${defaultSize}"`)
        }

        // Export as Pyreon component
        return `
import { h, mergeProps } from '@pyreon/core'
const _svg = ${JSON.stringify(svg)}
const isLive = (props) =>
  ['width', 'height', 'style'].some((name) => Object.getOwnPropertyDescriptor(props, name)?.get)
export default function SvgComponent(props) {
  const style = () => [
    'display:inline-flex;align-items:center;justify-content:center',
    props.width ? 'width:' + props.width + 'px' : '',
    props.height ? 'height:' + props.height + 'px' : '',
    props.style || '',
  ].filter(Boolean).join(';')
  return h('span', mergeProps(props, {
    dangerouslySetInnerHTML: { __html: _svg },
    style: isLive(props) ? style : style(),
  }))
}
`
      }

      // Image optimization loading
      if (!id.startsWith('\0virtual:zero-image:')) return null

      const rawPath = id.replace('\0virtual:zero-image:', '').split('?')[0] ?? id
      // resolveId now carries an absolute fs path for relative/aliased
      // imports (the `./img.png?optimize` and `~/img.png?optimize` cases
      // that used to ENOENT / double-`public`). Trust an existing
      // absolute path; only an unresolved public-dir web path
      // (`/foo.png?optimize`) falls back to `<root>/public/…`.
      const absPath = existsSync(rawPath)
        ? rawPath
        : rawPath.startsWith('/')
          ? join(root, 'public', rawPath)
          : rawPath

      if (!isBuild) {
        const result = await loadDevImage(
          absPath,
          rawPath,
          base,
          placeholderStrategy,
          placeholderSize,
        )

        return emitDescriptor(result)
      }

      if (cdn) {
        const image = await loadCdnImage(absPath, rawPath, this, {
          cdn,
          base: isRelativeBase(base) ? '/' : base,
          widths: defaultWidths,
          formats: defaultFormats,
          qualityFor,
          placeholderStrategy,
          placeholderSize,
          outSubDir,
        })
        if (image) return emitDescriptor(image)
      }

      const { image: processed, files } = await processImage(absPath, {
        widths: defaultWidths,
        formats: defaultFormats,
        qualityFor,
        placeholderStrategy,
        placeholderSize,
        outSubDir,
        cacheDir: cacheDir(),
        serverBuild: this.environment?.config.consumer === 'server',
      })

      emitProcessedSources(processed, files, outSubDir, this)
      rebuildFormatSrcsets(processed, absPath)

      return emitDescriptor(processed)
    },
  }
}

/**
 * Whether `rawPath` is a public-dir web path (e.g. `/logo.png`, served from `public/` at the web root). `resolveId` hands
 * absolute fs paths for relative and aliased imports (`/Users/…/img.png`), and those are real files.
 */
function isPublicPath(rawPath: string): boolean {
  return rawPath.startsWith('/') && !existsSync(rawPath)
}

interface EmitContext {
  emitFile: (f: { type: 'asset'; fileName: string; source: Uint8Array }) => string
}

interface CdnOptions {
  cdn: ImageCdnProvider
  base: string
  widths: number[]
  formats: ImageFormat[]
  qualityFor: (format: ImageFormat) => number
  placeholderStrategy: PlaceholderStrategy
  placeholderSize: number
  outSubDir: string
}

async function loadDevImage(
  absPath: string,
  rawPath: string,
  base: string,
  strategy: 'blur' | 'color' | 'none',
  placeholderSize: number,
): Promise<ProcessedImage> {
  const metadata = await getImageMetadata(absPath)
  // A file on disk goes through Vite's `/@fs/` prefix: a literal `/Users/…` URL is a 404 in dev.
  const publicPath = joinBase(base, isPublicPath(rawPath) ? rawPath : `/@fs/${absPath}`)

  return {
    src: publicPath,
    srcset: '',
    width: metadata.width,
    height: metadata.height,
    placeholder: await generatePlaceholder(absPath, strategy, placeholderSize),
    formats: [],
    sources: [{ src: publicPath, width: metadata.width, format: 'original' }],
  }
}

/**
 * CDN mode: the CDN makes the variants of the original, which ships here. Null when the provider returns null for one of them:
 * the image is then processed locally.
 */
async function loadCdnImage(
  absPath: string,
  rawPath: string,
  ctx: EmitContext,
  opts: CdnOptions,
): Promise<ProcessedImage | null> {
  const input = await readFile(absPath)
  const ext = extname(absPath)
  const hash = createHash('sha256').update(input).digest('hex').slice(0, 8)
  const shipped = isPublicPath(rawPath) ? null : posix.join(opts.outSubDir, `${basename(absPath, ext)}-${hash}${ext}`)
  const src = encodeURI(shipped === null ? rawPath : `/${shipped}`)
  const sources: ProcessedImage['sources'] = []

  for (const format of opts.formats) {
    for (const width of opts.widths) {
      const url = opts.cdn(src, { width, quality: opts.qualityFor(format), format, base: opts.base })
      if (url == null) return null
      sources.push({ src: url, width, format })
    }
  }

  if (shipped !== null) ctx.emitFile({ type: 'asset', fileName: shipped, source: input })
  const { width, height } = imageMetadataFromBuffer(input, ext)
  const placeholder = await generatePlaceholder(absPath, opts.placeholderStrategy, opts.placeholderSize)
  const image: ProcessedImage = { src, srcset: '', width, height, placeholder, formats: [], sources }
  rebuildFormatSrcsets(image, src)

  return image
}

function emitProcessedSources(
  processed: ProcessedImage,
  files: Map<string, Uint8Array>,
  outSubDir: string,
  ctx: EmitContext,
) {
  for (const source of processed.sources) {
    const fileName = posix.join(outSubDir, source.src)
    const ref = ctx.emitFile({ type: 'asset', fileName, source: files.get(source.src)! })
    // Vite puts the URL here once the bundle is written, as for its own assets: with the base path, a CDN base, `./` or
    // `renderBuiltUrl`, and encoded, because a space in a file name would split a srcset.
    source.src = `__VITE_ASSET__${ref}__`
  }
}

function rebuildFormatSrcsets(processed: ProcessedImage, fallbackPath: string) {
  const formatGroups = new Map<string, string[]>()
  for (const s of processed.sources) {
    let group = formatGroups.get(s.format)
    if (!group) {
      group = []
      formatGroups.set(s.format, group)
    }
    group.push(`${s.src} ${s.width}w`)
  }
  processed.formats = [...formatGroups.entries()].map(([fmt, entries]) => ({
    type: `image/${fmt}`,
    srcset: entries.join(', '),
  }))

  const lastFormat = processed.formats.at(-1)
  processed.srcset = lastFormat?.srcset ?? ''
  processed.src = processed.sources.at(-1)?.src ?? fallbackPath
}

/**
 * Read basic image metadata.
 * Uses minimal binary header parsing — no external dependencies.
 */
async function getImageMetadata(absPath: string): Promise<ImageMetadata> {
  return imageMetadataFromBuffer(await readFile(absPath), extname(absPath))
}

