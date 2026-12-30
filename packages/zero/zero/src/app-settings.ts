/**
 * The app's Vite config in a second Vite that runs without the config file: the
 * server build of `zero build`, and the loader of `content.config.ts` in
 * `@pyreon/zero-content`.
 *
 * Everything that the app writes counts there too, as it does on the dev
 * server, a key that Vite gets later as well. `NOT_FOR_THE_SERVER` names what
 * does not, each with the reason.
 */
import type { EnvironmentOptions, InlineConfig, Plugin, ResolvedConfig } from 'vite'

const OWN_WAY = 'The second Vite gets it from its caller, as this build resolved it.'
const BROWSER_FILES = 'It says which files the browser gets, and how they are written. What the server has to do alike, `settingsForServer` names.'
const DEV_SERVER = 'It is for the dev server.'
const OUTPUT = 'It is about what this build prints. The second Vite prints errors only.'
const CONFIG_FILE = 'It is about the config file, which was read already.'

/** For the config, and for `environments.ssr` in it, which has some of the same keys. */
export const NOT_FOR_THE_SERVER = {
  root: OWN_WAY,
  base: OWN_WAY,
  mode: OWN_WAY,
  plugins: 'The caller picks them: those of the app run again (`pickUserPlugins`), those of Pyreon are made anew.',
  build: BROWSER_FILES,
  input: BROWSER_FILES,
  builder: BROWSER_FILES,
  dev: DEV_SERVER,
  server: DEV_SERVER,
  preview: 'It is for `zero preview`.',
  optimizeDeps: DEV_SERVER,
  forceOptimizeDeps: DEV_SERVER,
  isBundled: DEV_SERVER,
  cacheDir: 'Two builds in one folder would remove the files of each other.',
  logLevel: OUTPUT,
  customLogger: OUTPUT,
  clearScreen: OUTPUT,
  devtools: OUTPUT,
  configFile: CONFIG_FILE,
  configLoader: CONFIG_FILE,
} satisfies Partial<Record<keyof InlineConfig, string>>

const without = <T extends object, K extends string>(from: T, keys: Record<K, unknown>): Omit<T, K> =>
  Object.fromEntries(Object.entries(from).filter(([key]) => !Object.hasOwn(keys, key))) as Omit<T, K>

/** The two answers that Vite reads in three places: see `appSettings`. */
const PACKAGES = { external: true, noExternal: true }

/** `ssr.external` or `ssr.noExternal`, as Vite adds them up: `true` is all packages. */
const together = <T>(lists: readonly (T | T[] | true | undefined)[]): T[] | true =>
  lists.includes(true) ? true : (lists as (T | T[] | undefined)[]).flatMap((list) => list ?? [])

type ForTheServer<T> = Omit<T, keyof typeof NOT_FOR_THE_SERVER>

export interface AppSettings extends ForTheServer<InlineConfig> {
  ssr: Omit<NonNullable<InlineConfig['ssr']>, 'external' | 'noExternal'> & { external: string[] | true; noExternal: (string | RegExp)[] | true }
}

/**
 * What the second Vite gets of `config`. Vite lets an app say the same in up to
 * three places, for all sides and for the server. Where the second Vite has a
 * value of its own to add, this makes one place of them.
 */
export function appSettings(config: InlineConfig): AppSettings {
  const forAll = without(config, NOT_FOR_THE_SERVER)
  const forServer: ForTheServer<EnvironmentOptions> = without(config.environments?.ssr ?? {}, NOT_FOR_THE_SERVER)
  const places = [config.resolve, config.ssr, forServer.resolve]

  return {
    ...forAll,
    define: { ...forAll.define, ...forServer.define },
    resolve: without(forAll.resolve ?? {}, PACKAGES),
    ssr: {
      ...without(config.ssr ?? {}, NOT_FOR_THE_SERVER),
      external: together(places.map((place) => place?.external)),
      noExternal: together(places.map((place) => place?.noExternal)),
    },
    environments: { ssr: { ...without(forServer, { define: true }), resolve: without(forServer.resolve ?? {}, PACKAGES) } },
  }
}

const settingsOf = new WeakMap<ResolvedConfig, AppSettings>()

/**
 * Reads the config before a plugin adds to it. Each plugin of the app runs in
 * the second Vite too, and adds there what is right for a server.
 */
export function appSettingsPlugin(): Plugin {
  let settings = appSettings({})

  return {
    name: 'pyreon-zero-app-settings',
    apply: 'build',
    config: {
      order: 'pre',
      handler(config) {
        settings = appSettings(config)
      },
    },
    configResolved(config) {
      settingsOf.set(config, settings)
    },
  }
}

/** What `buildSsrBundle` gets of the browser build `config`. Its options say why the two builds have to agree on each. */
export const settingsForServer = (config: ResolvedConfig) => ({
  app: settingsOf.get(config),
  mode: config.mode,
  base: config.base,
  assetsInlineLimit: config.build.assetsInlineLimit,
  assetsDir: config.build.assetsDir,
  cssTarget: config.build.cssTarget,
  cssMinify: config.build.cssMinify,
})
