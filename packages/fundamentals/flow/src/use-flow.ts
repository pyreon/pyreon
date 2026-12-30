import { onUnmount } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { _lastingWith } from '@pyreon/reactivity/internal'
import { createFlow } from './flow'
import type { FlowConfig, FlowInstance } from './types'

/**
 * Component-scoped wrapper around `createFlow` that auto-disposes the
 * instance when the calling component unmounts. Use this inside a
 * component body to avoid the manual `onUnmount(() => flow.dispose())`
 * boilerplate.
 *
 * @example
 * ```tsx
 * const MyDiagram = () => {
 *   const flow = useFlow<MyData>({
 *     nodes: [{ id: '1', position: { x: 0, y: 0 }, data: { kind: 'start' } }],
 *     edges: [],
 *   })
 *   return <Flow instance={flow}><Background /></Flow>
 * }
 * ```
 *
 * For flows owned outside the component tree (singleton, app store, etc.)
 * keep using `createFlow` directly and dispose manually.
 */
export function useFlow<TData = Record<string, unknown>>(
  config: FlowConfig<TData>,
): FlowInstance<TData> {
  return _lastingWith(useFlow, config, makeFlow<TData>)
}

function makeFlow<TData>(config: FlowConfig<TData>, now: () => FlowConfig<TData>): FlowInstance<TData> {
  const instance = createFlow<TData>(config)
  let last = config
  // The next run of a React component can bring another setting. The graph is what the instance holds by now.
  effect(() => {
    const next = now()
    for (const name of Object.keys(next) as (keyof typeof next)[]) {
      if (name !== 'nodes' && name !== 'edges' && next[name] !== last[name]) Object.assign(instance.config, { [name]: config[name] })
    }
    last = next
  })
  onUnmount(() => {
    instance.dispose()
  })

  return instance
}
