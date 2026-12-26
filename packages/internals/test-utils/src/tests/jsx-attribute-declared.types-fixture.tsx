/** @jsxImportSource @pyreon/core */
import type { PyreonHTMLAttributes } from '@pyreon/core'

/**
 * An app that declares names itself. A name JSX does not know is added, and a
 * second declaration of a known name has to have the same type.
 */
declare module '@pyreon/core' {
  interface InputAttributes {
    autocomplete?: string
    // @ts-expect-error `readonly` is known, with another type
    readonly?: boolean
  }
  interface SvgAttributes {
    'app-layer'?: number
    // @ts-expect-error `marker-end` is known, with another type
    'marker-end'?: string | null
  }
}

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'app-chart': { kind?: string }
      'app-anything': any
      'app-picker': PyreonHTMLAttributes & { onPick?: (e: CustomEvent<number>) => void }
      // @ts-expect-error `animate` is known, with other attributes
      animate: { dur?: string }
    }
  }
}

export const input = () => <input autocomplete="off" readonly tabindex={0} />
export const layer = () => <path app-layer={2} marker-end={() => 'url(#a)'} />
export const chart = () => <app-chart kind="bar" />
export const anything = () => <app-anything whatever={{ deep: true }} />
export const picker = () => <app-picker class="wide" onPick={(e) => e.detail.toFixed()} />
// @ts-expect-error the declared attributes of the element are checked
export const chartWrong = () => <app-chart kind={1} />
