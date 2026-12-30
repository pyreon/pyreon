import { mergeProps, provide } from '@pyreon/core'
import { batch, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { omit } from '@pyreon/ui-core'
import type { PseudoProps } from '../types/pseudo'
import type { ComponentFn } from '../types/utils'
import { localContext } from './localContext'

type Props = PseudoProps & Record<string, any>

// Keys this HOC consumes — extracted into a frozen Set so `omit()` can
// reuse the pre-built shape on every render (saves the per-call Set
// allocation the array-form would pay).
const HOC_OWN_KEYS = new Set([
  'onMouseEnter',
  'onMouseLeave',
  'onMouseUp',
  'onMouseDown',
  'onFocus',
  'onBlur',
  '$rocketstate',
])

type State = Record<string, any>

/** The flags of the events. A React or Preact app runs the body below with every render, and they stay as they are. */
const makeFlags = () => ({ hover: signal(false), focus: signal(false), pressed: signal(false) })

/**
 * Higher-order component that wraps a component with a LocalProvider,
 * detecting pseudo-states (hover, focus, pressed) via mouse/focus events
 * and broadcasting them through local context to child rocketstyle components.
 *
 * In Pyreon, context is provided via provide(), and state is managed
 * with signals instead of useState.
 *
 * **Descriptor preservation contract** — pre-fix this HOC used a
 * parameter-destructure (`({ onMouseEnter, …, ...props })`) and a final
 * value-spread (`{ ...props, ...events, $rocketstate }`). Both fire
 * every getter on the incoming props object — including the
 * `_rp(() => signal())`-converted getter descriptors that
 * `makeReactiveProps` installs for compiler-emitted reactive props.
 * Result: any signal-driven prop (`href`, `disabled`, `class`, ...) on a
 * rocketstyle-wrapped component with `provider: true` got snapshot-read
 * at this HOC entry, collapsing the live subscription to a one-shot
 * value. Downstream `applyProp` / `_bind` never re-fired on signal
 * change, so the DOM stayed static.
 *
 * Post-fix: receive `props` as a single argument; read named keys lazily
 * inside the event closures (so event-handler property descriptors fire
 * at mouse-event time, not at HOC setup); use `omit()` (descriptor-copy
 * from `@pyreon/ui-core`) to build the rest-props object and
 * `mergeProps` (from `@pyreon/core`) to assemble the final props passed
 * downstream.
 *
 * Same contract PR #584 established for the outer attrs / styled HOCs.
 * createLocalProvider was missed by that sweep — it sits between
 * EnhancedComponent and the styled leaf only when `options.provider: true`
 * (top-level rocketstyle wrappers), which is exactly the surface where
 * consumer-reported reactive-href breakage was seen on ui-components
 * Buttons.
 */
const createLocalProvider = (WrappedComponent: ComponentFn<any>) => {
  const HOCComponent: ComponentFn<Props> = (props) => {
    const { hover, focus, pressed } = _lasting(createLocalProvider, null, makeFlags)

    // The handler of the user is read when the event comes, never at setup: it may be a getter.
    const on = (name: string, change: () => void) => (e: Event) => {
      change()
      const user = props[name] as ((e: Event) => void) | undefined
      if (user) user(e)
    }
    const events = {
      onMouseEnter: on('onMouseEnter', () => hover.set(true)),
      // One update for both flags: it comes with every mouse that leaves a provider.
      onMouseLeave: on('onMouseLeave', () =>
        batch(() => {
          hover.set(false)
          pressed.set(false)
        }),
      ),
      onMouseDown: on('onMouseDown', () => pressed.set(true)),
      onMouseUp: on('onMouseUp', () => pressed.set(false)),
      onFocus: on('onFocus', () => focus.set(true)),
      onBlur: on('onBlur', () => focus.set(false)),
    }

    // `$rocketstate` is an accessor when it comes from EnhancedComponent.
    const readGiven = (): State => {
      const state = props.$rocketstate

      return (typeof state === 'function' ? state() : state) ?? {}
    }

    // The flags of the events, beside those that a prop or a parent gives. For the components inside: getters, so a
    // consumer follows only the flags that it reads.
    const readState = (): State => {
      const state = readGiven()
      const { pseudo } = state

      return {
        ...state,
        pseudo: {
          ...pseudo,
          get hover() {
            return hover() || !!pseudo?.hover
          },
          get focus() {
            return focus() || !!pseudo?.focus
          },
          get pressed() {
            return pressed() || !!pseudo?.pressed
          },
        },
      }
    }

    // For the component itself: the values. The styler reads the state tracked and works out the CSS untracked. `given`
    // has the flags without those of the events, for the default step.
    const readOwn = (): State => {
      const state = readState()

      return { ...state, pseudo: { ...state.pseudo, given: readGiven().pseudo } }
    }

    // Provide local context for child rocketstyle components
    provide(localContext, readState)

    // Build the rest-props object via descriptor-copy (omit() from
    // @pyreon/ui-core preserves getter descriptors). Then merge with our
    // event handlers and the resolved $rocketstate using canonical
    // `mergeProps` from @pyreon/core — the events + $rocketstate layers
    // are static data so their data descriptors override any same-named
    // getters on restProps. All three sources are non-null at this site
    // (omit always returns an object; events and $rocketstate are
    // freshly-constructed literals).
    const restProps = omit(props, HOC_OWN_KEYS)
    const finalProps = mergeProps(restProps as Record<string, unknown>, events, {
      $rocketstate: readOwn,
    })

    return WrappedComponent(finalProps)
  }

  return HOCComponent
}

export default createLocalProvider
