/**
 * How the server that renders the pages learns which stylesheets a page needs
 * (`clientStyles` of `createHandler` and `renderPage`): the constant
 * `__ZERO_CLIENT_STYLES__` of its bundle, for the static build and for the
 * server that is deployed.
 */
import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { ClientStyles } from '@pyreon/server'
import type { Plugin, Rolldown } from 'vite'
import { type ClientOutput, type ClientStylesheets, type FileAddress, type ViteManifest, clientStyles, clientStylesheets, staticFiles } from './client-files'
import { CREATE_SERVER_ONLY, consoleWarn } from './config-code'
import { everyPageIslandsOnly, islandsOnlyPages, scanRouteFilesWithExports, toPosixPath } from './fs-router'
import { type ModuleGraph, partsOf } from './page-parts'
import { ShownModules } from './shown-modules'
import { SYNTHETIC_ENTRY_NAME, mkdirOnce, writeFileAtomic } from './ssr-build-shared'
import type { RenderMode, ZeroConfig } from './types'

/** The client build that the pages belong to. */
export interface BuiltClient {
  root: string
  /** Where it wrote its files. */
  outDir: string
  built: ClientOutput | undefined
  manifest: ViteManifest | undefined
  /** Its modules: the context of a plugin of that build. */
  graph: ModuleGraph
  address: FileAddress
  /** Vite's `html.cspNonce`. */
  nonce: string | undefined
}

/** What the build of the server gets: `define` and plugins. */
export interface ServerPageStyles {
  define: Record<string, string>
  plugins: Plugin[]
  /** What that build puts beside the files of the client build, once it has run: files of single pages. */
  pageFiles: ReadonlySet<string>
}

const defined = (styles: ClientStyles | undefined): string => JSON.stringify(styles) ?? 'undefined'

export async function serverPageStyles(client: BuiltClient, config: ZeroConfig, mode: RenderMode): Promise<ServerPageStyles> {
  const routesDir = toPosixPath(join(client.root, 'src', 'routes'))
  const pages = await scanRouteFilesWithExports(routesDir, mode).catch(() => [])
  // The ids that the routes module gives its routes, with the modules.
  const files = new Map(pages.map(({ filePath }) => [`${routesDir}/${filePath}`, realFile(`${routesDir}/${filePath}`)]))
  if (everyPageIslandsOnly(pages, config.routeRules)) {
    const pageFiles = new Set<string>()

    return { define: { __ZERO_CLIENT_STYLES__: JSON.stringify(TOKEN) }, plugins: [pageFilesPlugin(client, files, pageFiles)], pageFiles }
  }
  const built = stylesheetsOf(client)
  if (built === undefined) return { define: {}, plugins: [], pageFiles: new Set() }
  const isIslandsOnly = islandsOnlyPages(pages, config.routeRules)
  const parts = await partsOf(client.graph, files, pages.some((page) => !page.isLayout && isIslandsOnly(page)))
  const styles = clientStyles({ parts, shared: built.shared, stylesheets: (file) => built.of(file) ?? [], nonce: client.nonce })

  return { define: { __ZERO_CLIENT_STYLES__: defined(styles) }, plugins: [], pageFiles: new Set() }
}

function stylesheetsOf({ manifest, built, root, address }: BuiltClient): ClientStylesheets | undefined {
  return manifest && clientStylesheets({ manifest, chunks: built?.chunks, root, address, relativeFn: relative })
}

/** Stands in the server bundle until {@link pageFilesPlugin} knows the stylesheets. */
const TOKEN = '%PYREON_CLIENT_STYLES%'

/** The token as a bundle has it: a minifier picks the quotes. */
const WRITTEN_TOKEN = /(["'`])%PYREON_CLIENT_STYLES%\1/g

/**
 * The files of an app whose every page is islands-only (`hydrate = 'islands'`).
 * No page starts the app in the browser, so the client build has no route code
 * (`loadRoutesModule`) and writes nothing that only the pages import. The
 * server build has the pages: this plugin runs in it, puts their stylesheets,
 * images and fonts beside the files of the client build, and says which
 * stylesheets belong to which route. The islands that run in the browser are in
 * the client build, and a page links the files of that one. What only the
 * server's own code uses (an API route, the middleware of a page) stays where
 * it is (`ShownModules`).
 *
 * An adapter with an edge runtime builds the server once more, as a single
 * file with a single stylesheet: that build takes the names from the first one.
 *
 * Before Vite's own `generateBundle`, which drops every asset of a server build.
 */
export function pageFilesPlugin(client: BuiltClient, files: ReadonlyMap<string, string>, pageFiles: Set<string>): Plugin {
  const address = (file: string): string => client.address(publicName(file))
  const modules = new ShownModules(new Set(files.values()))
  let shown: ReadonlySet<string> | undefined
  let styles: string | undefined

  return {
    name: 'pyreon-zero:page-files',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      shown = undefined
    },
    async buildEnd(error) {
      if (error) return
      for (const id of this.getModuleIds()) {
        const code = this.getModuleInfo(id)?.code
        if (code) await modules.read(code, id, (specifier, importer) => this.resolve(specifier, importer))
      }
    },
    // Vite writes one stylesheet for a chunk, so what no page uses goes into a chunk of its own.
    outputOptions(options) {
      const own = options.codeSplitting
      if (own === false) return null
      const { groups = [], ...rest } = typeof own === 'object' ? own : {}
      const isUnshown = (id: string, ctx: Rolldown.ChunkingContext): boolean => {
        shown ??= modules.all((one) => ctx.getModuleInfo(one))

        return STYLESHEET.test(id) && !shown.has(id)
      }
      const unshown = { name: (id: string, ctx: Rolldown.ChunkingContext) => (isUnshown(id, ctx) ? 'unshown' : null), priority: Number.MAX_SAFE_INTEGER }

      return { ...options, codeSplitting: { ...rest, groups: [unshown, ...groups] } }
    },
    generateBundle: {
      order: 'pre',
      async handler(_options, bundle) {
        if (styles === undefined) {
          shown ??= modules.all((id) => this.getModuleInfo(id))
          const parts = await partsOf(this, files, true)
          const stylesheetsWith = stylesheetsIn(bundle, shown)
          const stylesheets = new Set<string>()
          const addressesOf = (chunks: readonly string[]): string[] =>
            stylesheetsWith(chunks).map((name) => {
              stylesheets.add(name)

              return address(name)
            })
          const ofModule = (file: string): string[] => addressesOf(chunksOf(bundle, files.get(file) ?? file))
          const inClient = stylesheetsOf(client)
          styles = defined(
            clientStyles({
              parts,
              shared: addressesOf(Object.keys(bundle).filter((file) => isEntry(bundle[file]))),
              stylesheets: ofModule,
              // Also when that is an empty list: the browser has those rules already, and a copy would come after the page's own.
              ofIsland: (file) => inClient?.of(file) ?? ofModule(file),
              noAppPages: true,
              nonce: client.nonce,
            }),
          )
          const assets = assetsOf(this, bundle, client.root, stylesheets, shown)
          const added = [...new Set([...stylesheets, ...assets])].filter((file) => !client.built?.files.has(publicName(file)))
          for (const file of added) pageFiles.add(publicName(file))
          await Promise.all(added.map((file) => writeAsset(client.outDir, bundle[file])))
        }
        nameStylesheets(bundle, styles)
      },
    },
  }
}

const STYLESHEET = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/

/** Puts the names in the place of the token. Only a server entry of the app that answers in a way of its own has none. */
function nameStylesheets(bundle: Rolldown.OutputBundle, styles: string): void {
  const chunks = Object.values(bundle).filter((output) => output.type === 'chunk')
  const holders = chunks.filter((chunk) => chunk.code.includes(TOKEN))
  for (const chunk of holders) chunk.code = chunk.code.replaceAll(WRITTEN_TOKEN, () => styles)
  if (holders.length > 0 ? holders.every((chunk) => !chunk.code.includes(TOKEN)) : styles === 'undefined') return
  const isGenerated = chunks.some((chunk) => chunk.isEntry && SYNTHETIC_ENTRY_NAME.test(chunk.facadeModuleId ?? ''))
  if (holders.length > 0 || isGenerated || chunks.some((chunk) => chunk.code.includes(CREATE_SERVER_ONLY))) {
    throw new Error(
      '[Pyreon] The server build has no place for the list of the stylesheets of the pages, so the pages would be without styles. '
        + 'A plugin that changes the code of the server is the likely cause: leave `__ZERO_CLIENT_STYLES__` and its value as they are.',
    )
  }
  consoleWarn(
    '[Pyreon] The pages do not link their stylesheets: every page is islands-only, so no script brings them, and the server entry of the app does not use `createServer`, which links them. '
      + "Add it to src/entry-server.ts: `export default createServer({ routes, routeMiddleware, apiRoutes })` from '@pyreon/zero/server' (https://pyreon.dev/docs/ssr).",
  )
}

/** The file as the bundler names it, which follows symbolic links. */
function realFile(file: string): string {
  try {
    return toPosixPath(realpathSync(file))
  } catch {
    return file
  }
}

const isEntry = (output: Rolldown.OutputBundle[string] | undefined): boolean => output?.type === 'chunk' && output.isEntry

/**
 * What loads with chunks of the bundle, without the stylesheets of modules that no page shows. The bundle takes the
 * shape of a manifest for it, so that one function follows the imports of both.
 */
function stylesheetsIn(bundle: Rolldown.OutputBundle, shown: ReadonlySet<string>): (chunks: readonly string[]) => string[] {
  const manifest: ViteManifest = {}
  for (const [file, output] of Object.entries(bundle)) {
    if (output.type !== 'chunk') continue
    const css = output.moduleIds.some((id) => shown.has(id)) ? [...(output.viteMetadata?.importedCss ?? [])] : []
    manifest[file] = { file, imports: output.imports, css }
  }

  return (chunks) => staticFiles(manifest, chunks).css
}

const chunksOf = (bundle: Rolldown.OutputBundle, module: string): string[] =>
  Object.values(bundle)
    .filter((output) => output.type === 'chunk' && !output.isEntry && output.moduleIds.includes(module))
    .map((chunk) => chunk.fileName)

/** How the code of a module names a file until the bundle has its address. */
const FILE_REFERENCE = /(?:__VITE_ASSET__|import\.meta\.ROLL(?:UP|DOWN)_FILE_URL_)([\w$]{22})/g

/** The file of a module id: without the query of `?url`, `?optimize`. */
const fileOf = (id: string): string => toPosixPath(id).replace(/[?#].*$/, '')

/** Says of a file whether one of the texts has its address. */
function namedIn(texts: readonly string[]): (file: string) => boolean {
  // A minifier escapes a bracket and an apostrophe: `photo\(1\).jpg`.
  const plain = texts.map((text) => text.replaceAll('\\', ''))

  return (file) => plain.some((text) => text.includes(`/${encodeURI(basename(file))}`))
}

/** A stylesheet that a module imports for its address. */
const BY_ADDRESS = /[?&]url(?:&|$)/

/**
 * The files that a page may name in its HTML (images, fonts, a stylesheet with `?url`), or its stylesheets in a
 * `url()`. `linked` are the stylesheets that the pages link: a chunk has those, and a page only names what it
 * imports for the address.
 */
function assetsOf(ctx: Rolldown.PluginContext, bundle: Rolldown.OutputBundle, root: string, linked: Iterable<string>, shown: ReadonlySet<string>): string[] {
  const ids = [...ctx.getModuleIds()]
  const files = new Set(ids.map(fileOf))
  const shownFiles = new Set([...shown].map(fileOf))
  const shownSheets = new Set([...shown].filter((id) => BY_ADDRESS.test(id)).map(fileOf))
  const emitted = emittedFiles(ctx, bundle, ids, shown)
  const inPages = (asset: Rolldown.OutputAsset): boolean => {
    const sources = asset.originalFileNames.map((file) => realFile(resolve(root, file))).filter((file) => files.has(file))
    const isShown = (file: string): boolean => (STYLESHEET.test(asset.fileName) ? shownSheets : shownFiles).has(file)

    return sources.length > 0 ? sources.some(isShown) : emitted(asset.fileName)
  }
  const assets = Object.values(bundle).filter((output) => output.type === 'asset')
  const named = assets.filter(inPages).map((asset) => asset.fileName)
  const sheets = new Set([...linked, ...named.filter((file) => STYLESHEET.test(file))])
  const inStyles = namedIn(assets.filter((asset) => sheets.has(asset.fileName)).map((sheet) => String(sheet.source)))

  return assets.map((asset) => asset.fileName).filter((file) => named.includes(file) || inStyles(file))
}

/**
 * Says of a file that a plugin made (the sizes of an image, a font) whether a page may name it: the code of a shown
 * module does, or a file that shown modules are in, and then no module says for whom the plugin added it.
 */
function emittedFiles(
  ctx: Rolldown.PluginContext,
  bundle: Rolldown.OutputBundle,
  ids: readonly string[],
  shown: ReadonlySet<string>,
): (file: string) => boolean {
  const inModules = (some: readonly string[]): ((file: string) => boolean) => {
    const code = some.flatMap((id) => ctx.getModuleInfo(id)?.code ?? [])
    const named = new Set(code.flatMap((text) => [...text.matchAll(FILE_REFERENCE)].map(([, reference]) => fileNameOf(ctx, reference as string))))

    // The original of an image for a CDN has the address that zero gave it.
    return (file) => named.has(file) || code.some((text) => text.includes(`/${encodeURI(file)}`))
  }
  const ofPages = inModules(ids.filter((id) => shown.has(id)))
  const ofServer = inModules(ids.filter((id) => !shown.has(id)))
  const isWritten = namedIn(Object.values(bundle).flatMap((output) => (output.type === 'chunk' && output.moduleIds.some((id) => shown.has(id)) ? output.code : [])))

  return (file) => ofPages(file) || (!SOURCE_MAP.test(file) && isWritten(file) && !ofServer(file))
}

/** Undefined for a reference that this build does not know: text that only looks like one. */
function fileNameOf(ctx: Rolldown.PluginContext, reference: string): string | undefined {
  try {
    return ctx.getFileName(reference)
  } catch {
    return undefined
  }
}

/** A script names its source map, and a page does not. */
const SOURCE_MAP = /\.map$/

/** The stylesheet of the entry has the layouts, and its name comes from the entry's file. */
const publicName = (file: string): string => file.replace(SYNTHETIC_ENTRY_NAME, 'layouts')

/** A name holds the hash of its content, so a file that is there is the same. */
async function writeAsset(outDir: string, asset: Rolldown.OutputAsset | Rolldown.OutputChunk | undefined): Promise<void> {
  if (asset?.type !== 'asset') return
  const target = join(outDir, publicName(asset.fileName))
  if (existsSync(target)) return
  await mkdirOnce(dirname(target))
  await writeFileAtomic(target, asset.source)
}
