/** Framework colour-mode read and `<UserScope>` through the public compiler facade. */
import type { CompilerPlugin } from '@pyreon/native-compiler/plugin-api'

/** The local names this file imports `UserScope` as. */
const userScopes = (fileState: <T>(key: string, init: () => T) => T): Set<string> =>
  fileState('@pyreon/core/user-scope', () => new Set<string>())

type ImportNode = { type: string; imported?: { name?: string }; local?: { name?: string }; source?: { value?: unknown }; specifiers?: ImportNode[] }

export const corePlugin: CompilerPlugin = {
  name: '@pyreon/core',
  apiVersion: 2,
  modules: ['@pyreon/core'],
  exportRoles: { onMount: 'later', onUpdate: 'later', onUnmount: 'later' },
  calls: { useColorMode: () => ({ type: 'color-mode' }) },
  destructureCalls: ['useColorMode'],
  scanModule(scan) {
    for (const node of scan.body as unknown as readonly ImportNode[]) {
      if (node.type !== 'ImportDeclaration' || node.source?.value !== '@pyreon/core') continue
      for (const spec of node.specifiers ?? []) {
        if (spec.imported?.name === 'UserScope' && spec.local?.name) userScopes(scan.fileState).add(spec.local.name)
      }
    }
  },
  // `resetScope()` does not run natively, so a `<UserScope>` never leaves: it is its children, in the same place.
  rewriteElement: (el, ctx) =>
    userScopes(ctx.fileState).has(el.tag) ? { kind: 'jsx-fragment', children: el.children } : undefined,
  decls: {
    'color-mode': {
      legacyKind: 'color-scheme',
      usesColorScheme: true,
      snapshot: true,
      swift: (decl, ctx) =>
        `private var ${ctx.ident(decl.name)}: String { pyreonColorScheme == .dark ? "dark" : "light" }`,
      kotlin: (decl, ctx) =>
        `val ${ctx.ident(decl.name)} = if (isSystemInDarkTheme()) "dark" else "light"`,
    },
  },
}
export default corePlugin
