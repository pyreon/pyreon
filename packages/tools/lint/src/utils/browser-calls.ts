/**
 * The calls of a compat layer's framework that say a function runs in a browser
 * only. A server render calls the component and none of these functions, in the
 * layer as in the original framework, so `document` is safe in them.
 *
 * Not in the list, because a server does run them: Vue's `watchEffect` (but for
 * one with `flush: 'post'`) and `nextTick`, Solid's `createRenderEffect`,
 * `createComputed` and `createMemo`, Svelte's `onDestroy` and React's `useMemo`
 * and `useState`.
 */
import { type CompatLayer, isLayerImport } from './compat-layer'
import { unwrapExpression } from './padding'

const REACT = ['useEffect', 'useLayoutEffect', 'useInsertionEffect', 'useImperativeHandle']

const LAYER_HOOKS: Record<CompatLayer, readonly string[]> = {
  react: REACT,
  preact: [...REACT, 'useSignalEffect'],
  vue: [
    'onBeforeMount',
    'onMounted',
    'onBeforeUpdate',
    'onUpdated',
    'onBeforeUnmount',
    'onUnmounted',
    'onActivated',
    'onDeactivated',
    'watchPostEffect',
  ],
  solid: ['createEffect', 'onMount'],
  svelte: ['onMount', 'beforeUpdate', 'afterUpdate'],
}

const LAYER_METHODS = new Set(['componentDidMount', 'componentDidUpdate', 'componentWillUnmount'])

export interface BrowserCalls {
  /** The values in this node that only a browser calls: a function, the name of one, or a list of dependencies. */
  browserOnly: (node: any) => readonly any[]
  /** The function that a call like `useCallback(fn, deps)` hands on, and its other arguments. */
  callback: (node: any) => readonly any[]
}

/** What a file imports: the local name → the module and the name there (`*` for the whole module). */
function importedNames(program: any): Map<string, { module: string; name: string }> {
  const names = new Map<string, { module: string; name: string }>()
  for (const { type, source, specifiers } of program.body) {
    if (type !== 'ImportDeclaration') continue
    for (const { imported, local } of specifiers) {
      names.set(local.name, { module: source.value, name: imported?.name ?? imported?.value ?? '*' })
    }
  }

  return names
}

/** Does `{ flush: 'post' }` or another object of options say `value` for `key`? */
function hasOption(options: any, key: string, value: string): boolean {
  const { properties = [] } = unwrapExpression(options) ?? {}

  return properties.some((p: any) => (p.key?.name ?? p.key?.value) === key && unwrapExpression(p.value).value === value)
}

/** The calls of this file that name browser-only code. `layer` is the compat layer that runs the file. */
export function browserCalls(program: any, layer: CompatLayer): BrowserCalls {
  const imports = importedNames(program)

  /** `useEffect` of `react` for `useEffect(…)`, `effectAlias(…)` and `React.useEffect(…)`. */
  const called = (node: any): { module: string; name: string } | undefined => {
    if (node?.type !== 'CallExpression') return undefined
    const { callee } = node
    if (callee.type === 'Identifier') return imports.get(callee.name)
    if (callee.type !== 'MemberExpression' || callee.computed) return undefined
    const from = imports.get(callee.object.name)

    return from?.name === '*' ? { module: from.module, name: callee.property.name } : undefined
  }

  const layerHook = (node: any): string => {
    const from = called(node)

    return from && isLayerImport(from.module, layer) ? from.name : ''
  }

  const isReact = layer === 'react' || layer === 'preact'

  return {
    browserOnly(node) {
      if (isReact && node.type === 'MethodDefinition' && LAYER_METHODS.has(node.key.name)) return [node.value]
      const hook = layerHook(node)
      // Solid's usual form is `createEffect(on(count, fn))`: the effect alone calls what `on` gets.
      if (LAYER_HOOKS[layer].includes(hook)) return node.arguments.flatMap((value: any) => (layerHook(value) === 'on' ? value.arguments : [value]))
      if (hook === 'watchEffect' && hasOption(node.arguments[1], 'flush', 'post')) return node.arguments.slice(0, 1)
      // A server asks for the third argument, the snapshot for servers. Without one it asks for the second.
      if (hook === 'useSyncExternalStore') return node.arguments.slice(0, node.arguments.length > 2 ? 2 : 1)

      return []
    },
    callback: (node) => (isReact && layerHook(node) === 'useCallback' ? node.arguments : []),
  }
}
