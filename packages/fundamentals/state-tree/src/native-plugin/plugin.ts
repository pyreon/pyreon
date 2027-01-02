import { type AstNode, type CompilerPlugin, type DeclIR, type ExtPayload, type MemberEmitScope, type ModuleItemEmitter, type ModuleParseContext } from '@pyreon/native-compiler/plugin-api'
import { recognizeModel } from './recognize'
import { emitKotlinModel, emitSwiftModel } from './emit'
import { modelReceivers } from './receivers'
import { modelOf, modelScope } from './types'
import { modelStubs } from './stubs'

/** `scope` with `member` as the one function or view that is looked at; the other functions are out of it. */
const withMember = (scope: MemberEmitScope, member: DeclIR & { name: string }): MemberEmitScope => ({
  ...scope,
  declarations: [...scope.declarations.filter(decl => decl.kind !== 'function' && !('name' in decl && decl.name === member.name)), member],
})

const modelItem: ModuleItemEmitter = {
  after: 'models', legacyList: 'models', receivers: modelReceivers,
  typing: {
    fields: item => modelOf(item).fields,
    // The expression of a view is the one that is emitted: the scope of the model holds a copy of it.
    scopes: item => [
      ...(modelOf(item).views ?? []).map(view => withMember(modelScope(item, view.selfParam), { kind: 'computed', name: view.name, expr: view.expr })),
      ...(modelOf(item).methods ?? []).map(method => withMember(modelScope(item, method.selfParam), method)),
    ],
  },
  swift: emitSwiftModel, kotlin: emitKotlinModel,
}
export const stateTreePlugin: CompilerPlugin = Object.freeze({
  name: '@pyreon/state-tree', apiVersion: 2,
  modules: Object.freeze(['@pyreon/state-tree']), exportRoles: Object.freeze({ model: 'definition' }),
  topLevel(node: AstNode, ctx: ModuleParseContext) {
    const model = recognizeModel(node, ctx)
    return model === null ? undefined : { type: 'model', name: model.instanceName, payload: model as unknown as ExtPayload }
  },
  items: Object.freeze({ model: modelItem }), tier2Calls: Object.freeze(['model']), stubs: modelStubs,
})
