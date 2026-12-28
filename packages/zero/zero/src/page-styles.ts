/**
 * How the server that renders the pages learns which stylesheets a page needs
 * (`clientStyles` of `createHandler` and `renderPage`): the constant
 * `__ZERO_CLIENT_STYLES__` of its bundle, for the static build and for the
 * server that is deployed.
 */
import { existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import type { ClientStyles } from '@pyreon/server'
import type { Plugin, Rolldown } from 'vite'
import { type FileAddress, type ViteManifest, clientStyles, computeClientStyles, staticFiles } from './client-files'
import { everyPageIslandsOnly, islandsOnlyPages, scanRouteFilesWithExports, toPosixPath } from './fs-router'
import { type ModuleGraph, type PageParts, type RouteFile, partsOf } from './page-parts'
import { SYNTHETIC_ENTRY_NAME, mkdirOnce, writeFileAtomic } from './ssr-build-shared'
import type { RenderMode, ZeroConfig } from './types'

/** The client build that the pages belong to. */
export interface BuiltClient {
  root: string
  /** Where it wrote its files. */
  outDir: string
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
}

const defined = (styles: ClientStyles | undefined): string => JSON.stringify(styles) ?? 'undefined'

export async function serverPageStyles(client: BuiltClient, config: ZeroConfig, mode: RenderMode): Promise<ServerPageStyles> {
  const routesDir = toPosixPath(join(client.root, 'src', 'routes'))
  const pages = await scanRouteFilesWithExports(routesDir, mode).catch(() => [])
  const all = everyPageIslandsOnly(pages, config.routeRules)
  const isIslandsOnly = islandsOnlyPages(pages, config.routeRules)
  // The ids that the routes module gives its routes.
  const routeFiles = pages.map((page): RouteFile => ({ id: `${routesDir}/${page.filePath}`, islandsOnly: all || (!page.isLayout && isIslandsOnly(page)) }))
  if (all) {
    return { define: { __ZERO_CLIENT_STYLES__: JSON.stringify(TOKEN) }, plugins: [pageFilesPlugin(client, routeFiles)] }
  }
  if (client.manifest === undefined) return { define: {}, plugins: [] }

  return { define: { __ZERO_CLIENT_STYLES__: defined(clientStylesOf(client, await partsOf(client.graph, routeFiles))) }, plugins: [] }
}

function clientStylesOf({ manifest, root, address, nonce }: BuiltClient, parts: PageParts): ClientStyles | undefined {
  return manifest && computeClientStyles({ manifest, parts, root, address, nonce, relativeFn: relative })
}

/** Stands in the server bundle until {@link pageFilesPlugin} knows the stylesheets. */
const TOKEN = '%PYREON_CLIENT_STYLES%'

/**
 * The files of an app whose every page is islands-only (`hydrate = 'islands'`).
 * No page starts the app in the browser, so the client build has no route code
 * (`loadRoutesModule`) and writes nothing that only the pages import. The
 * server build has the pages: this plugin runs in it, puts their stylesheets,
 * images and fonts beside the files of the client build, and says which
 * stylesheets belong to which route. The islands that run in the browser are in
 * the client build, and a page links the files of that one.
 *
 * An adapter with an edge runtime builds the server once more, as a single
 * file with a single stylesheet: that build takes the names from the first one.
 *
 * Before Vite's own `generateBundle`, which drops every asset of a server build.
 */
export function pageFilesPlugin(client: BuiltClient, routeFiles: readonly RouteFile[]): Plugin {
  const address = (file: string): string => client.address(publicName(file))
  let styles: string | undefined

  return {
    name: 'pyreon-zero:page-files',
    apply: 'build',
    enforce: 'pre',
    generateBundle: {
      order: 'pre',
      async handler(_options, bundle) {
        const files = new Set(assetsOf(this, bundle, client.root, routeFiles))
        if (styles === undefined) {
          const parts = await partsOf(this, routeFiles)
          const stylesheets = stylesheetsIn(bundle)
          const inClient = clientStylesOf(client, { ...parts, routes: new Map() })?.islands ?? {}
          const own = clientStyles({
              parts: { ...parts, islands: new Map([...parts.islands].filter(([name]) => !Object.hasOwn(inClient, name))) },
              shared: Object.keys(bundle).filter((file) => isEntry(bundle[file])),
              chunksOf: (file) => chunksOf(bundle, file),
              stylesheets: (chunks) => {
                const names = stylesheets(chunks)
                for (const name of names) files.add(name)

                return names.map(address)
              },
              nonce: client.nonce,
            })
          styles = defined({ ...own, islands: { ...own?.islands, ...inClient } })
        }
        const code = styles
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === 'chunk') chunk.code = chunk.code.replaceAll(JSON.stringify(TOKEN), () => code)
        }
        await Promise.all([...files].map((file) => writeAsset(client.outDir, bundle[file])))
      },
    },
  }
}

const isEntry = (output: Rolldown.OutputBundle[string] | undefined): boolean => output?.type === 'chunk' && output.isEntry

/** What loads with chunks of the bundle, which has the shape of a manifest for it: one function follows the imports of both. */
function stylesheetsIn(bundle: Rolldown.OutputBundle): (chunks: readonly string[]) => string[] {
  const manifest: ViteManifest = {}
  for (const [file, output] of Object.entries(bundle)) {
    if (output.type === 'chunk') manifest[file] = { file, imports: output.imports, css: [...(output.viteMetadata?.importedCss ?? [])] }
  }

  return (chunks) => staticFiles(manifest, chunks).css
}

const chunksOf = (bundle: Rolldown.OutputBundle, module: string): string[] =>
  Object.values(bundle)
    .filter((output) => output.type === 'chunk' && !output.isEntry && output.moduleIds.includes(module))
    .map((chunk) => chunk.fileName)

/** The file of a module id: without the query of `?url`, `?optimize`. */
const fileOf = (id: string): string => toPosixPath(id).replace(/[?#].*$/, '')

/**
 * The images, fonts and other files that a page may name in its HTML, or a
 * stylesheet in a `url()`. Not a file that only the server's own code imports
 * (an API route, the middleware): no browser gets that from another build
 * either.
 */
function assetsOf(ctx: Rolldown.PluginContext, bundle: Rolldown.OutputBundle, root: string, routeFiles: readonly RouteFile[]): string[] {
  const modules = new Set([...ctx.getModuleIds()].map(fileOf))
  const reached = new Set<string>()
  const visit = (id: string): void => {
    if (reached.has(id)) return
    reached.add(id)
    const info = ctx.getModuleInfo(id)
    info?.importedIds.forEach(visit)
    info?.dynamicallyImportedIds.forEach(visit)
  }
  for (const { id } of routeFiles) visit(id)
  const ofPages = new Set([...reached].map(fileOf))
  const named = new Set(Object.values(bundle).flatMap((output) => (output.type === 'chunk' ? [...(output.viteMetadata?.importedAssets ?? [])] : [])))

  return Object.values(bundle)
    .filter((output) => {
      if (output.type !== 'asset') return false
      const sources = output.originalFileNames.map((file) => toPosixPath(resolve(root, file))).filter((file) => modules.has(file))

      return sources.length > 0 ? sources.some((file) => ofPages.has(file)) : named.has(output.fileName)
    })
    .map((asset) => asset.fileName)
}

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
