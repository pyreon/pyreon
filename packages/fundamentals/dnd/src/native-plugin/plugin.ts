// How `@pyreon/dnd` crosses to native: `const s = useSortable({ items, by, onReorder, axis? })` lowers to the
// `PyreonSortableState` engine both runtimes ship (list REORDER within one list). The web hook returns ref
// callbacks the author attaches to DOM nodes; on native `ref={s.containerRef}` / `ref={s.itemRef(key)}` become
// SwiftUI `.draggable` / `.dropDestination` and Compose long-press drag modifiers. The engine reads its source
// and reorder sink through closures over the component's own state, so they are bound where the compiler binds
// containers (`midOrder`): `.onAppear` on SwiftUI (a `@State` initializer cannot capture `self`), a `bind` call
// in the composable body on Compose.
//
// `axis` and `disabled` are properties of the engine that follow their value: `.onChange(of:initial:)` on SwiftUI (the
// closure of `.onAppear` would keep the first value of a prop), an assignment in the composable body on Compose. A written
// `axis` stays an argument. Every other option of the web hook is a warning with its name: a board that stops accepting
// cross-list drops on a device must not do so without a word.

import {
  staticPropKey,
  unwrapTypeLayers,
  type CallRecognizer,
  type CompilerPlugin,
  type DeclEmitter,
  type EmitContext,
  type ExprIR,
  type ExtDecl,
  type RefModifierLowering,
  type StatementIR,
  type TypeIR,
} from '@pyreon/native-compiler/plugin-api'
import { dragDropCalls, dragDropDecls, dragDropRef } from './drag-drop'
import { dndStubs } from './stubs'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

const SORTABLE_TYPE = 'sortable'
export const DND_PLUGIN_NAME = '@pyreon/dnd'

interface SortablePayload {
  readonly itemsBody: ExprIR
  readonly keyParam: string
  readonly keyBody: ExprIR
  readonly reorderParam: string
  readonly reorderBody: readonly StatementIR[]
  /** Written out: `'vertical'` or `'horizontal'`. */
  readonly axis: 'vertical' | 'horizontal'
  /** A test that is true while the list runs horizontally. */
  readonly horizontal: ExprIR | null
  readonly disabled: ExprIR | null
}

const payloadOf = (decl: ExtDecl): SortablePayload => decl.payload as unknown as SortablePayload

const recognizeSortable: CallRecognizer = (_call, ctx) => {
  const name = ctx.declName
  const configArg = unwrapTypeLayers(ctx.args[0] as AnyNode | undefined)
  if (!configArg || configArg.type !== 'ObjectExpression') {
    ctx.report(
      `useSortable declaration \`${name}\`: argument must be an object literal { items, by, onReorder } to lower natively. Falling back to silent-drop.`,
    )
    return undefined
  }

  let itemsBody: ExprIR | undefined
  let keyParam: string | undefined
  let keyBody: ExprIR | undefined
  let reorderParam: string | undefined
  let reorderBody: StatementIR[] | undefined
  let axis: 'vertical' | 'horizontal' = 'vertical'
  let horizontal: ExprIR | null = null
  let disabled: ExprIR | null = null

  for (const prop of (configArg.properties as AnyNode[] | undefined) ?? []) {
    if (prop?.type !== 'Property' && prop?.type !== 'ObjectProperty') continue
    if (ctx.hasDynamicKey(prop)) {
      ctx.warnDynamicKey(prop, `useSortable declaration \`${name}\`: config`)
      continue
    }
    const keyName = staticPropKey(prop)
    if (!keyName) continue
    const valueNode = unwrapTypeLayers(prop.value as AnyNode | undefined)

    if (keyName === 'items') {
      // `items: () => rows()` — an expression-body getter, the same contract as createTableState's `data`.
      if ((valueNode?.type === 'ArrowFunctionExpression' || valueNode?.type === 'FunctionExpression') && valueNode.body?.type !== 'BlockStatement') {
        itemsBody = ctx.expr(valueNode.body as AnyNode)
      }
    } else if (keyName === 'by') {
      if (valueNode?.type === 'ArrowFunctionExpression' && (valueNode.params as AnyNode[] | undefined)?.length === 1 && valueNode.body?.type !== 'BlockStatement') {
        const p = ((valueNode.params as AnyNode[])[0] as AnyNode | undefined)?.name as string | undefined
        if (p !== undefined) {
          keyParam = p
          keyBody = ctx.expr(valueNode.body as AnyNode)
        }
      }
    } else if (keyName === 'onReorder') {
      // A VOID callback, so an expression body must lower to a bare expression statement — NOT a function declaration,
      // whose `return <expr>` is invalid inside a Kotlin lambda (`return` there targets the enclosing function, and an
      // assignment is not an expression).
      if (valueNode?.type === 'ArrowFunctionExpression') {
        const p = ((valueNode.params as AnyNode[] | undefined)?.[0] as AnyNode | undefined)?.name as string | undefined
        reorderParam = p ?? 'next'
        reorderBody =
          valueNode.body?.type === 'BlockStatement'
            ? ctx.statements(valueNode.body as AnyNode)
            : [{ kind: 'expr' as const, expr: ctx.expr(valueNode.body as AnyNode) }]
      }
    } else if (keyName === 'axis') {
      if (valueNode?.type === 'Literal') axis = valueNode.value === 'horizontal' ? 'horizontal' : 'vertical'
      else {
        const value = ctx.expr(valueNode as AnyNode)
        const isCompound = value.kind === 'ternary' || value.kind === 'logical'
        horizontal = { kind: 'comparison', op: '==', left: isCompound ? { kind: 'paren', inner: value } : value, right: { kind: 'literal', value: 'horizontal' } }
      }
    } else if (keyName === 'disabled') {
      const getter = valueNode?.type === 'ArrowFunctionExpression' || valueNode?.type === 'FunctionExpression'
      if (getter && valueNode.body?.type === 'BlockStatement') {
        ctx.report(`useSortable declaration \`${name}\`: \`disabled\` must be a boolean or a function with one expression (\`() => locked()\`). It is left out, so the list can always be reordered.`)
      } else disabled = ctx.expr((getter ? valueNode.body : valueNode) as AnyNode)
    } else if (keyName === 'groupId' || keyName === 'onCrossListDrop' || keyName === 'onCrossListReceive') {
      ctx.report(
        `useSortable declaration \`${name}\`: \`${keyName}\` (cross-list boards) has NO native lowering — the native engine reorders WITHIN one list only, so a drag between two lists will not fire on iOS/Android. Keep a cross-list board behind a \`<Web>\` escape hatch, or model the move explicitly (remove from one signal, insert into the other).`,
      )
    } else if (keyName === 'label' || keyName === 'messages') {
      ctx.report(
        `useSortable declaration \`${name}\`: \`${keyName}\` (screen-reader announcement text) is not used natively — VoiceOver/TalkBack announce the item's own accessibility label instead. Set \`accessibilityLabel\` on the row for a native-friendly announcement.`,
      )
    }
  }

  if (!itemsBody) {
    ctx.report(
      `useSortable declaration \`${name}\`: \`items\` must be an expression-body getter (\`() => rows()\`) to lower natively. Falling back to silent-drop.`,
    )
    return undefined
  }
  if (keyParam === undefined || !keyBody) {
    ctx.report(
      `useSortable declaration \`${name}\`: \`by\` must be a single-param expression-body arrow (\`(item) => item.id\`) to lower natively. Falling back to silent-drop.`,
    )
    return undefined
  }
  if (reorderParam === undefined || !reorderBody) {
    ctx.report(
      `useSortable declaration \`${name}\`: \`onReorder\` must be an arrow function (\`(next) => items.set(next)\`) to lower natively. Falling back to silent-drop.`,
    )
    return undefined
  }
  return { type: SORTABLE_TYPE, payload: { itemsBody, keyParam, keyBody, reorderParam, reorderBody, axis, horizontal, disabled } as never }
}

const rowElement = (type: TypeIR): TypeIR => (type.kind === 'array' ? type.element : { kind: 'unknown' })

/**
 * The `by` key, coerced to `String`. The web `by` returns `string | number` (both are valid `<For by>` keys), but
 * the native engine keys on `String` so one drag payload type serves every row type — `String` already conforms
 * to `Transferable`, which is what lets a consumer's row type stay conformance-free. A string-typed key passes
 * through unchanged; anything else is interpolated (total, and identical to `String(describing:)` for the scalar
 * keys this accepts).
 */
const swiftKey = (ctx: EmitContext, key: ExprIR, at: number): string => {
  const emitted = ctx.expr(key, at)
  return ctx.inferType(key).kind === 'string' ? emitted : `"\\(${emitted})"`
}
const kotlinKey = (ctx: EmitContext, key: ExprIR, at: number): string => {
  const emitted = ctx.expr(key, at)
  return ctx.inferType(key).kind === 'string' ? emitted : `(${emitted}).toString()`
}

/** The engine properties that follow a value: the property, the value, and what the property gets for it. */
const followed = (decl: ExtDecl, ctx: EmitContext, axis: (test: string) => string): { property: string; value: string; set: (now: string) => string }[] => {
  const { horizontal, disabled } = payloadOf(decl)

  return [
    ...(horizontal === null ? [] : [{ property: 'axis', value: ctx.expr(horizontal, 8), set: axis }]),
    ...(disabled === null ? [] : [{ property: 'disabled', value: ctx.expr(disabled, 8), set: (now: string) => now }]),
  ]
}

const sortableDecl: DeclEmitter = {
  // The declaration was a closed `sortable` compiler kind before it moved here; the struct names the compiler
  // derives from a declaration's shape hash it under that name, so emitted names did not move.
  legacyKind: SORTABLE_TYPE,
  lifecycle: {
    // A `.onAppear` on a transparent conditional would restart with every branch flip (see `DeclLifecycle.stableHost`).
    stableHost: true,
    midOrder: 20,
    swift(decl, ctx) {
      const { itemsBody, keyParam, keyBody, reorderParam, reorderBody } = payloadOf(decl)
      const name = ctx.ident(decl.name)
      // An empty callback body is ONE blank line (the statements joined), which a caller leaves unindented.
      const body = reorderBody.length === 0 ? [''] : ctx.statements(reorderBody, 10, undefined, { callback: true }).map((st) => `    ${st}`)
      const follows = followed(decl, ctx, (test) => `${test} ? .horizontal : .vertical`)

      return [
        `.onAppear {`,
        `  ${name}.bind(`,
        `    items: { ${ctx.expr(itemsBody, 10)} },`,
        `    by: { ${ctx.ident(keyParam)} in ${swiftKey(ctx, keyBody, 10)} },`,
        `    onReorder: { ${ctx.ident(reorderParam)} in`,
        ...body,
        `    }`,
        `  )`,
        `}`,
        ...follows.map((f) => `.onChange(of: ${f.value}, initial: true) { _, pyreonNow in ${name}.${f.property} = ${f.set('pyreonNow')} }`),
      ]
    },
    kotlin(decl, ctx) {
      const { itemsBody, keyParam, keyBody, reorderParam, reorderBody } = payloadOf(decl)
      const body = reorderBody.length === 0 ? [''] : ctx.statements(reorderBody, 4, undefined, { callback: true }).map((st) => `  ${st}`)
      const follows = followed(decl, ctx, (test) => `if (${test}) PyreonSortAxis.HORIZONTAL else PyreonSortAxis.VERTICAL`)

      return [
        `${ctx.ident(decl.name)}.bind({ ${ctx.expr(itemsBody, 2)} }, { ${ctx.ident(keyParam)} -> ${kotlinKey(ctx, keyBody, 2)} }) { ${ctx.ident(reorderParam)} ->`,
        ...body,
        `}`,
        ...follows.map((f) => `${ctx.ident(decl.name)}.${f.property} = ${f.set(f.value)}`),
      ]
    },
  },
  swift(decl, ctx) {
    const { itemsBody, axis } = payloadOf(decl)
    const element = rowElement(ctx.inferType(itemsBody))
    const axisArg = axis === 'horizontal' ? 'axis: .horizontal' : ''
    return `@State private var ${ctx.ident(decl.name)} = PyreonSortableState<${ctx.rowType(element)}>(${axisArg})`
  },
  kotlin(decl, ctx) {
    const { itemsBody, axis } = payloadOf(decl)
    const element = rowElement(ctx.inferType(itemsBody))
    const axisArg = axis === 'horizontal' ? 'PyreonSortAxis.HORIZONTAL' : ''
    return `val ${ctx.ident(decl.name)} = remember { PyreonSortableState<${ctx.rowType(element)}>(${axisArg}) }`
  },
}

/** What a `ref` value binds: the sortable's container, or one item by key. `null` for every other ref, which keeps its existing behaviour. */
type SortableRefBinding = { readonly kind: 'container'; readonly state: string } | { readonly kind: 'item'; readonly state: string; readonly key: ExprIR }

function classifyRef(value: ExprIR, isSortable: (name: string) => boolean): SortableRefBinding | null {
  // `ref={s.containerRef}` — a bare member read.
  if (value.kind === 'member' && value.property === 'containerRef' && value.object.kind === 'identifier' && isSortable(value.object.name)) {
    return { kind: 'container', state: value.object.name }
  }
  // `ref={s.itemRef(key)}` — a one-argument call on the member.
  if (
    value.kind === 'call' &&
    value.callee.kind === 'member' &&
    value.callee.property === 'itemRef' &&
    value.callee.object.kind === 'identifier' &&
    isSortable(value.callee.object.name) &&
    value.args.length === 1
  ) {
    return { kind: 'item', state: value.callee.object.name, key: value.args[0] as ExprIR }
  }
  return null
}

const bindsSortable = (ctx: EmitContext) => (name: string) => ctx.decls(DND_PLUGIN_NAME, SORTABLE_TYPE).some((d) => d.name === name)

/**
 * `ref={s.containerRef}` / `ref={s.itemRef(key)}` → the sortable modifiers. Appended LAST so the drag wrapper sits
 * outside the element's own padding / background, which is what an author writing the SwiftUI by hand would do
 * (the lifted row carries its styling with it).
 */
const sortableRefs: RefModifierLowering = {
  swift(ref, _el, ctx) {
    const dragDrop = dragDropRef(ref, ctx, (modifier, name) => `.${modifier}(${name})`)
    if (dragDrop !== undefined) return dragDrop
    const binding = classifyRef(ref, bindsSortable(ctx))
    if (binding === null) return undefined
    const state = ctx.ident(binding.state)
    return binding.kind === 'container' ? `.pyreonSortableContainer(${state})` : `.pyreonSortableItem(${state}, key: ${swiftKey(ctx, binding.key, 0)})`
  },
  kotlin(ref, _el, ctx) {
    const dragDrop = dragDropRef(ref, ctx, (modifier, name) => `.${modifier}(${name})`)
    if (dragDrop !== undefined) return dragDrop
    const binding = classifyRef(ref, bindsSortable(ctx))
    if (binding === null) return undefined
    const state = ctx.ident(binding.state)
    return binding.kind === 'container' ? `.pyreonSortableContainer(${state})` : `.pyreonSortableItem(${state}, ${kotlinKey(ctx, binding.key, 0)})`
  },
}

/**
 * The `@pyreon/dnd` native plugin. Shipped by `@pyreon/dnd` itself and discovered from its manifest
 * (`pyreon.native.plugin`) when a source file imports the package.
 */
export const dndPlugin: CompilerPlugin = {
  name: DND_PLUGIN_NAME,
  apiVersion: 2,
  modules: ['@pyreon/dnd'],
  calls: { useSortable: recognizeSortable, ...dragDropCalls },
  // `const { ref, isOver } = useDroppable(…)` aliases onto the declaration like any other lowered hook.
  destructureCalls: ['useDraggable', 'useDroppable'],
  decls: { [SORTABLE_TYPE]: sortableDecl, ...dragDropDecls },
  refModifiers: sortableRefs,
  // `useSortable`, `useDraggable` and `useDroppable` lower; the rest do not, and the reasons differ per hook rather
  // than per package — so name the ones that cross instead of letting the blanket "web-only" line imply none do.
  // useDragMonitor is a page-global drag bus neither SwiftUI nor Compose exposes; useFileDrop is an OS-level file drag
  // between apps (iPad multitasking / Android multi-window), a different model entirely.
  unlowered: {
    '@pyreon/dnd': {
      supported: ['useSortable', 'useDraggable', 'useDroppable'],
      advice:
        '`useSortable({ items, by, onReorder })` DOES lower (the native PyreonSortableState engine), and so do `useDraggable({ data })` and `useDroppable({ canDrop, onDrop, edges })` — `ref={d.ref}` becomes the platform drag source / drop target, the payload crossing as JSON and decoded into the ANNOTATED type of the `onDrop` source parameter. useDragMonitor is a page-global drag bus and useFileDrop is OS-level file DnD — neither has a native analogue',
    },
  },
  stubs: dndStubs,
}
