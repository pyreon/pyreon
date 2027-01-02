import { madeIdentifier, type CompilerPlugin, type ExtPayload, type ModuleItemEmitter, type ModuleScanner, type AstNode, type ModuleParseContext } from '@pyreon/native-compiler/plugin-api'
import { STORE_VALUE, storeValueExpr } from './declared-value'
import { recognizeStore } from './recognize'
import { emitKotlinStore, emitSwiftStore } from './emit'
import { fieldOf as storeFieldOf, storeReceivers } from './receivers'
import { memberOf, storeOf, storeScope } from './types'
import { storeStubs } from './stubs'

/** What to do about a pattern no store part can be read by — the same wherever the store is declared. */
const destructureAdvice = (hook: string) =>
  `Taking \`${hook}()\` apart with a default, a \`...rest\` or a computed key is NOT lowered on native — the names emit unbound and the build fails on both targets with "cannot find 'store' in scope". Name each part instead: \`const { store } = ${hook}()\`, then \`const { x } = store\` or \`store.x\`. Every form reads the same native singleton.`

const scanModule: ModuleScanner = (scan) => {
  // A store imported from the file that defines it binds exactly as it does there (#4953).
  for (const item of scan.importedItems ?? []) {
    if (item.plugin !== '@pyreon/store' || item.type !== 'store') continue
    scan.aliasFactory(item.name, { kind: 'call', callee: scan.identifier(item.name), args: [] }, destructureAdvice(item.name))
  }
  for (const node of scan.body) {
    // biome-ignore lint/suspicious/noExplicitAny: ESTree declarations are read structurally.
    const top = node as any
    const declaration = top.type === 'ExportNamedDeclaration' ? top.declaration : top
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue
    for (const binding of declaration.declarations ?? []) {
      if (binding.id?.type !== 'Identifier' || binding.init?.type !== 'CallExpression' ||
        binding.init.callee?.type !== 'Identifier' || binding.init.callee.name !== 'defineStore') continue
      const hook = binding.id.name as string
      scan.aliasFactory(hook, { kind: 'call', callee: scan.identifier(hook), args: [] }, destructureAdvice(hook))
    }
  }
}
const storeItem: ModuleItemEmitter = {
  after: 'bindings', legacyList: 'stores',
  // The singleton is internal, so a file that imports the store hook from the file defining it reads it too (#4953).
  shared: true,
  receivers: storeReceivers,
  typing: {
    fields: (item) => storeOf(item).fields,
    scopes: (item) => [storeScope(item)],
    type(item, expr, infer) {
      // An action named as a value (`cart.store.buy`), typed by its signature.
      if (expr.kind === 'member') {
        const action = storeFieldOf(expr, item.name) === undefined ? undefined : memberOf(storeOf(item).methods, expr.property)
        return action === undefined ? undefined : { kind: 'function', params: action.params.map((p) => ({ type: p.type })), returnType: action.returnType }
      }
      if (expr.kind !== 'call' || expr.args.length !== 0 || expr.callee.kind !== 'member') return undefined
      const member = expr.callee
      if (member.object.kind !== 'member' || member.object.property !== 'store' ||
        member.object.object.kind !== 'call' || member.object.object.args.length !== 0 ||
        member.object.object.callee.kind !== 'identifier' || member.object.object.callee.name !== item.name) return undefined
      const store = storeOf(item)
      const field = memberOf(store.fields, member.property)
      if (field !== undefined) return field.type
      const computed = memberOf(store.computeds, member.property)
      if (computed?.type !== undefined) return computed.type
      if (computed !== undefined) {
        return infer({ kind: 'call', callee: madeIdentifier(computed.name), args: [] }, storeScope(item))
      }
      return undefined
    },
  },
  swift: emitSwiftStore,
  kotlin: emitKotlinStore,
}
export const storePlugin: CompilerPlugin = Object.freeze({
  name: '@pyreon/store', apiVersion: 2,
  modules: Object.freeze(['@pyreon/store']), exportRoles: Object.freeze({ defineStore: 'hook-definition' }), scanModule,
  topLevel(node: AstNode, ctx: ModuleParseContext) {
    const store = recognizeStore(node, ctx)
    return store === null ? undefined : { type: 'store', name: store.hookName, payload: store as unknown as ExtPayload }
  },
  items: Object.freeze({ store: storeItem }), exprs: Object.freeze({ [STORE_VALUE]: storeValueExpr }), tier2Calls: Object.freeze(['defineStore']),
  stubs: storeStubs,
})
