/**
 * A project on disk with the 0.59 types of a few packages, for the `one-name-per-concept` codemod. The declarations are the
 * ones 0.59 published, shortened to what the tests read.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { vi } from 'vitest'
import { oneName } from '../codemods/one-name'
import type { ProjectFile } from '../codemods/types'

vi.mock('../typescript', async (importOriginal) => {
  const real = await importOriginal<typeof import('../typescript')>()
  const { sharingLibraries } = await import('./shared-libraries')
  const shared = sharingLibraries(real.loadTs('the test'))

  return { ...real, loadTs: () => shared }
})

const TYPES: Readonly<Record<string, string>> = {
  '@pyreon/core': `
export type VNodeChild = object | string | number | boolean | null | undefined | (() => VNodeChild) | VNodeChild[]
export type ColorMode = 'light' | 'dark'
export type ColorModeInput = ColorMode | 'system'
export type Props = Record<string, unknown>
export type ComponentFn<P extends object = Props> = (props: P) => VNodeChild
export declare function h<P extends object>(type: ComponentFn<P>, props: (P & Props) | null, ...children: VNodeChild[]): object
export declare function h(type: string | ((p: any) => VNodeChild) | symbol, props: Props | null, ...children: VNodeChild[]): object
export namespace JSX {
  type Element = object
  interface IntrinsicElements { [tag: string]: { [prop: string]: unknown } }
  interface ElementChildrenAttribute { children: {} }
}`,
  '@pyreon/reactivity': `
export interface Signal<T> { (): T; set(value: T): void; peek(): T }
export type MaybeAccessor<T> = T | (() => T)
export interface EffectScope { stop(): void; runInScope<T>(fn: () => T): T }
export declare function effectScope(): EffectScope
export interface Resource<T> { data: Signal<T | undefined>; loading: Signal<boolean>; error: Signal<unknown> }
export declare function createResource<T>(fetcher: () => Promise<T>): Resource<T>`,
  '@pyreon/form': `
import type { Signal } from '@pyreon/reactivity'
export interface FormState<T> { isSubmitting: Signal<boolean>; submitError: Signal<unknown>; isValidating: Signal<boolean>; values: () => T }
export interface FormStateSummary { isSubmitting: boolean; submitError: unknown }
export declare function useForm<T>(options: { initialValues: T; onSubmit: (values: T) => void | Promise<void> }): FormState<T>
export declare function useFormState<T, R>(form: FormState<T>, selector: (state: FormStateSummary) => R): () => R`,
  '@pyreon/http': `
export interface RequestOptions { timeout?: number | false; headers?: Record<string, string> }
export interface HttpClient { get(url: string, options?: RequestOptions): Promise<unknown> }
export declare function createHttp(options?: RequestOptions & { baseUrl?: string }): HttpClient
export declare class TimeoutError extends Error { timeout: number }`,
  '@pyreon/http/server': `
export declare function getRequest(): { url: string } | undefined
export declare function runWithRequest<T>(request: { url: string }, fn: () => T): T`,
  '@pyreon/router': `export declare function useIsActive(path: string, exact?: boolean): () => boolean`,
  '@pyreon/hooks': `
export interface UseFetchResult<T> { data: () => T | undefined; isPending: () => boolean; error: () => unknown }
export declare function useFetch<T>(url: string): UseFetchResult<T>
export interface UseAuthResult<U> { readonly status: string; readonly user: U | null; readonly error: string | null; readonly isSigningIn: boolean; readonly isAuthenticated: boolean; signOut(): void }
export declare function useAuth<U = { name: string }>(): UseAuthResult<U>
export declare function useIdle(timeoutMs?: number, options?: { events?: string[]; initialState?: boolean }): () => boolean
export declare function useWindowResize(debounceMs?: number): () => { width: number }
export declare function useEventListener(event: string, handler: (e: Event) => void, options?: boolean | { passive?: boolean }, target?: EventTarget | (() => EventTarget | null)): void
export declare function useClipboard(options?: { timeout?: number }): { copied: () => boolean }`,
  '@pyreon/auth': `
import type { Signal } from '@pyreon/reactivity'
export type FetchLike = (input: string, init?: object) => Promise<object>
export interface RequestOptions { timeoutMs?: number; signal?: AbortSignal }
export interface OidcMetadata { issuer: string }
export interface SessionOptions { secrets: readonly string[]; maxAge?: number }
export declare function discover(issuer: string, fetchImpl?: FetchLike, opts?: RequestOptions): Promise<OidcMetadata>
export declare function exchangeCode(meta: OidcMetadata, client: object, flow: object, code: string, fetchImpl?: FetchLike, opts?: RequestOptions): Promise<object>
export declare function signSession(payload: { sub: string }, opts: SessionOptions, now?: number): Promise<string>
export declare function sessionCookie(name: string, value: string, maxAge?: number): string
export interface Auth { error: Signal<Error | null> }
export declare function createAuth(): Auth`,
  '@pyreon/query': `
import type { Signal } from '@pyreon/reactivity'
export interface UseQueryResult<T, E = Error> { data: Signal<T | undefined>; error: Signal<E | null>; isPending: Signal<boolean>; isLoading: Signal<boolean> }
export declare function useQuery<T>(options: () => { queryKey: unknown[]; queryFn: () => Promise<T> }): UseQueryResult<T>`,
  '@pyreon/feature': `
import type { FormState } from '@pyreon/form'
import type { Signal } from '@pyreon/reactivity'
export type FeatureFormState<T> = FormState<T> & { isLoading: Signal<boolean>; loadError: Signal<unknown> }
export declare function useFeatureForm<T>(): FeatureFormState<T>`,
  '@pyreon/elements': `
import type { VNodeChild } from '@pyreon/core'
export type SimpleProps<T> = { data: T[]; itemKey?: (item: T, index: number) => string | number; component?: unknown }
export type ObjectProps<T extends object> = { data: T[]; itemKey?: keyof T | ((item: T, index: number) => string | number); component?: unknown }
export interface ListComponent {
  <T extends string | number>(props: SimpleProps<T>): VNodeChild
  <T extends object>(props: ObjectProps<T>): VNodeChild
}
export declare const List: ListComponent`,
  '@pyreon/kinetic': `
export type StaggerConfigOpts = { appear?: boolean; timeout?: number; interval?: number }
export type KineticChain<Tag extends string> = {
  config: (opts: StaggerConfigOpts) => KineticComponent<Tag>
  stagger: (opts?: { interval?: number; reverseLeave?: boolean }) => KineticComponent<Tag>
}
export type KineticComponent<Tag extends string> = ((props: { tag?: Tag }) => null) & KineticChain<Tag>
export declare function kinetic<Tag extends string>(tag: Tag): KineticComponent<Tag>`,
  '@pyreon/zero': `
import type { Signal } from '@pyreon/reactivity'
export type Theme = 'light' | 'dark' | 'system'
export declare const theme: Signal<Theme>
export declare function setTheme(theme: Theme): void
export declare function toggleTheme(): void
export declare function ThemeToggle(props: { class?: string }): null
export interface RateLimitConfig { max?: number; window?: number; keyFn?: (ctx: unknown) => string }
export declare function rateLimitMiddleware(config: RateLimitConfig): unknown`,
  '@pyreon/zero/theme': `export { theme, setTheme, toggleTheme, ThemeToggle, type Theme } from '@pyreon/zero'`,
  '@pyreon/vue-compat': `
declare function TransitionGroupImpl<T = unknown>(props: { tag?: string; items: () => T[]; keyFn: (item: T, index: number) => string | number; render: (item: T) => object }): object
export declare const TransitionGroup: typeof TransitionGroupImpl`,
  '@pyreon/zero/og-image': `export declare function ogImagePath(templateName: string, locale?: string, outDir?: string, format?: 'png' | 'jpeg'): string`,
  '@pyreon/zero-content': `
export interface UseSearchOptions { catalogUrl?: string; fetchFn?: typeof fetch }
export declare function loadSearchIndex(catalogUrl?: string, fetchFn?: typeof fetch): Promise<object>
export declare function useSearch(options?: UseSearchOptions): object`,
  '@pyreon/ui-core': `
export type ThemeMode = 'light' | 'dark'
export type ThemeModeInput = ThemeMode | 'system'
export declare function useMode(): ThemeMode`,
  '@pyreon/a11y': `
export interface AnnounceOptions { politeness?: 'polite' | 'assertive'; clearAfter?: number }
export declare function announce(message: string, options?: AnnounceOptions): void`,
  '@pyreon/upload': `
export interface UploadError { status: number; retryAfter?: number }
export interface UploadFile { remaining(): number | undefined; error(): UploadError | undefined }
export declare function useUploader(): { files: () => UploadFile[] }
export declare function errorFromStatus(status: number, options?: { retryAfter?: string | null }): UploadError`,
  '@pyreon/code': `export interface SignalLike<T> { (): T; set(value: T): void }`,
  '@tanstack/query': `export interface Opts { timeout?: number; isPending: boolean }\nexport declare function run(opts: Opts): Opts`,
}

const RUNTIME = 'export declare const jsx: unknown\nexport { JSX } from "./index"\n'

export interface Migrated {
  files: Record<string, string>
  byHand: string[]
}

/** What the codemod is told to print for a place that needs the old versions back. */
export const COMMAND = 'npx the-command'

/** Packages with the types and the version of 0.60, by the name of the folder they are installed for (`''` is the root). */
export type Installed = Readonly<Record<string, Readonly<Record<string, string>>>>

/** Run the codemod over `files`; the result has every file, changed or not. A `package.json` or `tsconfig.json` is only written. */
export function migrateProject(files: Readonly<Record<string, string>>, without: readonly string[] = [], installed: Installed = {}): Migrated {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-one-name-'))
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  try {
    for (const [name, types] of Object.entries(TYPES)) {
      const [scope, pkg, sub] = name.split('/')
      if (without.includes(`${scope}/${pkg}`)) continue
      const dir = `node_modules/${scope}/${pkg}`
      write(`${dir}/${sub ?? 'index'}.d.ts`, `${types}\n`)
      if (sub === undefined) write(`${dir}/package.json`, JSON.stringify({ name, version: '0.59.0', types: './index.d.ts' }))
      if (name === '@pyreon/core') write(`${dir}/jsx-runtime.d.ts`, RUNTIME)
    }
    if (!without.includes('@pyreon/upload')) {
      // A path that only `exports` knows, as in the published packages.
      const dir = 'node_modules/@pyreon/upload'
      write(`${dir}/lib/types/core.d.ts`, `export { errorFromStatus } from '../../index'\n`)
      const exports = { '.': { types: './index.d.ts' }, './core': { types: './lib/types/core.d.ts' } }
      write(`${dir}/package.json`, JSON.stringify({ name: '@pyreon/upload', version: '0.59.0', types: './index.d.ts', exports }))
    }
    for (const [folder, packages] of Object.entries(installed)) {
      for (const [name, types] of Object.entries(packages)) {
        const dir = join(folder, 'node_modules', name)
        write(`${dir}/index.d.ts`, `${types}\n`)
        write(`${dir}/package.json`, JSON.stringify({ name, version: '0.60.0-rc.1', types: './index.d.ts' }))
      }
    }
    for (const [path, source] of Object.entries(files)) write(path, source)
    const input = sourcesOf(files)
    const { files: changed, byHand } = oneName.transformProject(root, input, COMMAND)
    const next = { ...files, ...Object.fromEntries(changed.map((f) => [f.path, f.next])) }
    // A second run, with the old packages still installed, has nothing left to do.
    const again = oneName.transformProject(root, sourcesOf(next), COMMAND)
    if (again.files.length > 0) throw new Error(`the second run changed ${again.files.map((f) => `${f.path}:\n${f.next}`).join('\n')}`)

    return {
      files: next,
      byHand: byHand.map((n) => `${n.path}:${n.line}: ${n.message}`),
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function sourcesOf(files: Readonly<Record<string, string>>): ProjectFile[] {
  return Object.entries(files).flatMap(([path, source]) => (oneName.matches(path) ? [{ path, source }] : []))
}

/** One file, `src/App.tsx`. */
export function migrateOne(source: string): { code: string; byHand: string[] } {
  const { files, byHand } = migrateProject({ 'src/App.tsx': source })

  return { code: files['src/App.tsx']!, byHand }
}
