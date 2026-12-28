/**
 * `nativeAuth`, checked against the store it names, without a toolchain.
 *
 * Every native module of a `nativeAuth` project reads its token as
 * `<store>().store.<token>()`. The native compiler lowers that read to the
 * store's singleton member whether or not the member exists, and says nothing:
 * a misspelt `token: 'tokn'` was `lowers` with no warning, and only `swiftc` /
 * `kotlinc` caught it, so `--strict-native` passed it on a machine without them.
 *
 * The check reads the store as the store plugin itself declared it (the
 * `@pyreon/store` item the compiler hands every module that imports it), so it
 * agrees with what the native build will see: the hook must be a store
 * `defineStore` declares in `from`, and `token` one of its string signals or
 * computeds. Each failure is a named "does NOT compile" warning on the module.
 *
 * A module the compiler refuses never reaches a plugin, and one whose store
 * cannot be read is refused. `namingNativeAuth` runs the check beside the refusal.
 */
import type { ResolvedNativeAuth } from '../core/config'

/** The slice of a native-compiler `ExtModuleItem` this check reads. */
interface ModuleItem {
  plugin: string
  type: string
  name: string
  payload: unknown
}

/** The slice of the compiler's `TypeIR` this check reads. */
interface TokenType {
  kind?: string
  branches?: readonly TokenType[]
}

/**
 * Whether a token of `type` lowers into the runtimes' `bearer(token: () -> String?)`
 * (Swift and Kotlin alike): a string, or a union whose every member other than
 * `null` / `undefined` is a string (`signal<string | null>(null)`, the logged-out
 * shape). An unknown type is left to the compile.
 */
function isTokenType(type: TokenType | undefined): boolean {
  if (type?.kind === undefined || type.kind === 'string') return true
  if (type.kind !== 'union') return false
  const present = (type.branches ?? []).filter((b) => b.kind !== 'null' && b.kind !== 'undefined')

  return present.length > 0 && present.every((b) => b.kind === 'string')
}

/** `string | null`, as the warning names a type. */
function typeText(type: TokenType | undefined): string {
  return type?.kind === 'union' ? (type.branches ?? []).map((b) => b.kind).join(' | ') : String(type?.kind)
}

/** The slice of the store plugin's `StoreIR` this check reads. */
interface StoreDeclaration {
  fields?: { name: string; type?: TokenType }[]
  computeds?: { name: string; type?: TokenType }[]
  methods?: { name: string }[]
}

/** A native-compiler plugin (API 2) with only a `transformIR` pass. */
export interface NativeAuthCheck {
  name: string
  apiVersion: 2
  transformIR: (module: { moduleItems?: readonly ModuleItem[] }, context: { source: string; warn: (message: string) => void }) => void
}

/** The native-compiler plugin that checks `nativeAuth` in every module that sends its token. */
export function nativeAuthCheck(auth: ResolvedNativeAuth): NativeAuthCheck {
  return {
    name: '@pyreon/lathe:native-auth',
    apiVersion: 2,
    transformIR(module, context) {
      // Only a module that sends the token: the literal `bearer(() => …)` Lathe writes.
      if (!context.source.includes(tokenRead(auth))) return
      for (const problem of nativeAuthProblems(auth, module.moduleItems ?? [])) context.warn(problem)
    },
  }
}

/** The token read of `auth`, as Lathe writes it into every native module. */
const tokenRead = (auth: ResolvedNativeAuth): string => `bearer(() => ${auth.store}().store.${auth.token}())`

/** The compiler's refusal of a module, with what is wrong with `nativeAuth`. */
export class RefusedModule extends Error {
  constructor(
    refusal: Error,
    readonly problems: readonly string[],
  ) {
    super(refusal.message, { cause: refusal })
  }
}

type Transform = (
  source: string,
  options: { target: 'swift' | 'kotlin'; filename?: string; moduleIndex?: unknown },
) => { code: string; warnings: string[] }

/**
 * `transform`, a compiler with `nativeAuthCheck`, whose refusal of a module also carries what that check says. The
 * compiler names the import it cannot read; the check names the option of the config to correct. It sees the store in
 * a module that only imports it, which the compiler has nothing to refuse in.
 */
export function namingNativeAuth(transform: Transform, auth: ResolvedNativeAuth): Transform {
  return (source, options) => {
    try {
      return transform(source, options)
    } catch (refusal) {
      if (!(refusal instanceof Error) || !source.includes(tokenRead(auth))) throw refusal
      const imported = source.split('\n').filter((line) => line.startsWith('import ') && line.includes(auth.store))

      throw new RefusedModule(refusal, transform(`${imported.join('\n')}\n// ${tokenRead(auth)}\n`, options).warnings)
    }
  }
}

/** What is wrong with `auth` given the module items the compiler resolved; empty when nothing is. */
export function nativeAuthProblems(auth: ResolvedNativeAuth, items: readonly ModuleItem[]): string[] {
  const head = `lathe: declaration \`${auth.store}\`: \`nativeAuth.bearer\``
  const read = `${auth.store}().store.${auth.token}()`
  const item = items.find((i) => i.plugin === '@pyreon/store' && i.type === 'store' && i.name === auth.store)
  if (!item) {
    return [
      `${head} reads the token from \`${auth.store}\` in \`${auth.from}\`, and no \`@pyreon/store\` store of that name is declared there ` +
        `(\`export const ${auth.store} = defineStore('…', () => ({ ${auth.token}: signal('') }))\`), so the token read names nothing natively and this module does NOT compile. ` +
        'Name the hook `defineStore` returned (`nativeAuth.bearer.store`).',
    ]
  }
  const store = item.payload as StoreDeclaration
  const member = [...(store.fields ?? []), ...(store.computeds ?? [])].find((m) => m.name === auth.token)
  if (!member) {
    const members = [...(store.fields ?? []), ...(store.computeds ?? []), ...(store.methods ?? [])].map((m) => `\`${m.name}\``)
    return [
      `${head} reads \`${read}\`, and the store \`${auth.store}\` declares no \`${auth.token}\` (it declares ${members.length > 0 ? members.join(', ') : 'nothing'}), ` +
        'so this module does NOT compile. Name the store\'s token signal (`nativeAuth.bearer.token`).',
    ]
  }
  if (!isTokenType(member.type)) {
    return [
      `${head} reads \`${read}\`, and \`${auth.token}\` is a ${typeText(member.type)} in the store \`${auth.store}\`: a bearer token is a string (or \`null\` / \`undefined\` when signed out), so this module does NOT compile. ` +
        `Hold the token in a string signal (\`signal('')\`, or \`signal<string | null>(null)\`).`,
    ]
  }

  return []
}
