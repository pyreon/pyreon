import { computed } from '@pyreon/reactivity'
import { _appComponent } from './app-component'
import { h } from './h'
import { splitProps } from './props'
import type { ComponentFn, Props, VNode, VNodeChild } from './types'

export interface DynamicProps extends Props {
  component: ComponentFn | string
}

/**
 * Render what the prop `tag` holds, with every other prop as it came.
 *
 * splitProps, not a destructure: the compiler lowers
 * `<Dynamic component={components[current()]} label={label()} />` to
 * GETTER-backed props, and a destructure reads each one once at setup. It
 * copies descriptors, so `rest` keeps its getters all the way to the rendered
 * element or component.
 */
function renderTag(props: Props, tag: string): VNodeChild {
  const [own, rest] = splitProps(props as Record<string, unknown>, [tag, 'children'])
  const render = (value: unknown): VNode | null => {
    if (!value) {
      if (process.env.NODE_ENV !== 'production') {
        // oxlint-disable-next-line no-console
        console.warn(
          tag === 'component'
            ? '[Pyreon] <Dynamic> received a falsy `component` prop. Nothing will be rendered.'
            : '[Pyreon] A JSX tag that is a prop or state has no value. Nothing will be rendered. Give it a component or an element name, or a default: `{ as: Tag = \'div\' }`.',
        )
      }

      return null
    }
    // Children must NOT remain in props. When the tag is a string
    // (e.g. <Dynamic component="h3">x</Dynamic>), runtime-dom's prop applier
    // forwards every prop key to setAttribute, so a leaked `children` prop
    // crashes with `setAttribute('children', ...)`. Re-emit them as h() rest
    // args so they land in vnode.children, which is where both string-tag
    // mounts and component-merge expect them.
    const children = own.children

    return h(
      _appComponent(value as ComponentFn | string),
      rest as Props,
      ...((children === undefined ? [] : Array.isArray(children) ? children : [children]) as VNodeChild[]),
    )
  }
  // Only a getter-backed tag can change. A static one renders once as a plain
  // VNode, the dominant shape; a reactive one is an accessor, so a change
  // mounts the new tag in place. The computed lets only a change through: what
  // is on the page, its focus and its input stay when the value is the same.
  if (!Object.getOwnPropertyDescriptor(props, tag)?.get) return render(own[tag])
  const value = computed(() => own[tag])

  return () => render(value())
}

export function Dynamic(props: DynamicProps): VNodeChild {
  return renderTag(props, 'component')
}

/**
 * Compiler ABI: a JSX tag that is a prop or state in Plain Mode, with the tag
 * in `_tag`. `<Row component={X}>` keeps its `component`, unlike with `Dynamic`.
 */
export function _tag(props: Props): VNodeChild {
  return renderTag(props, '_tag')
}
