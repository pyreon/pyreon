import type { BreakpointKeys } from '@pyreon/ui-core'
import type { DefaultDimensions } from '../constants/defaultDimensions'
import type { Css } from './styles'
import type { ThemeModeCallback } from './theme'
import type { CallBackParam, NullableKeys, ReturnCbParam, Spread, TObj, ValueOf } from './utils'

export type { DefaultDimensions }

export type ExtractNullableDimensionKeys<T> = {
  [P in keyof T as T[P] extends false ? never : P]: T[P]
}

export type ExtractDimensionKey<T extends DimensionValue> = T extends DimensionValueObj
  ? T['propName']
  : T

// Multi only when the object form declares `multi` (and not `multi: false`) —
// the runtime (`getMultipleDimensions`) checks `multi === true`. A
// transform-only dimension (`{ propName, transform: true }`) is single-value;
// typing every object form as multi accepted an array prop it never had.
export type ExtractDimensionMulti<T extends DimensionValue> = T extends DimensionValueObj
  ? 'multi' extends keyof T
    ? T['multi' & keyof T] extends false | undefined
      ? false
      : true
    : false
  : false

export type ExtractDimensionAttrsKeys<D extends Dimensions> = {
  [I in keyof D]: ExtractDimensionKey<D[I]>
}[keyof D]

export type DimensionValuePrimitive = string

export type DimensionValueObj = {
  propName: string
  multi?: boolean
  /** When true, this dimension is evaluated last and its values receive the accumulated theme as argument. */
  transform?: boolean
}

export type DimensionValue = DimensionValuePrimitive | DimensionValueObj
export type Dimensions = Record<string, DimensionValue>

export type MultiKeys<T extends Dimensions = Dimensions> = Partial<
  Record<ExtractDimensionKey<T[keyof T]>, true>
>

/** Mode-aware value — either the value directly or a m(light, dark) callback. */
type ModeAware<T> = T | ((mode: 'light' | 'dark') => T)

/**
 * A style value in a dimension slice, in every form a `.theme()` value takes:
 * a single value, a mobile-first array (`null` = inherit the smaller
 * breakpoint) or a breakpoint object. A responsive slice value wins from its
 * first breakpoint up (`mergeTheme` in utils/theme.ts).
 */
type ResponsiveValue<T> =
  | ModeAware<T>
  | readonly (ModeAware<T> | null | undefined)[]
  | Partial<Record<BreakpointKeys, ModeAware<T> | null | undefined>>

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends (...args: any[]) => any
    ? T[K]
    : NonNullable<T[K]> extends Record<string, any>
      ? | DeepPartial<NonNullable<T[K]>>
        | ModeAware<DeepPartial<NonNullable<T[K]>>>
        | Extract<T[K], null>
      : ResponsiveValue<T[K]>
}

/** The pseudo-state groups a theme nests (`hover: { color }` → `:hover`). */
type PseudoGroup = 'hover' | 'focus' | 'active' | 'disabled' | 'pressed' | 'readOnly'

/**
 * One dimension value's style object. With a typed `StylesDefault` (an app
 * augments it with unistyle's `ITheme`), the values are checked by their key,
 * and the pseudo groups nest one level; `CheckedDimension` finds a misspelling.
 * Without one
 * (`StylesDefault` is `{}`), any object is accepted, as before.
 */
export type DimensionStyle<CT> = [keyof CT] extends [never]
  ? DeepPartial<CT>
  : DeepPartial<CT> & { [P in Exclude<PseudoGroup, keyof CT>]?: DeepPartial<CT> | undefined }

/** `true` for a style object that has keys, and none of them is in `Known`. */
type HasNoKeyOf<V, Known> = V extends (...args: any) => any
  ? never
  : V extends object
    ? [keyof V] extends [never]
      ? never
      : [Extract<keyof V, Known>] extends [never]
        ? true
        : never
    : never

type IsMisspelt<V, CT> =
  | HasNoKeyOf<V, keyof CT | PseudoGroup>
  | { [G in Extract<keyof V, PseudoGroup>]: HasNoKeyOf<V[G], keyof CT> }[Extract<
      keyof V,
      PseudoGroup
    >]

// A record with any name (`Record<string, …>`) says nothing about its values.
type MisspeltIn<R, CT> = string extends keyof R
  ? never
  : { [K in keyof R]: true extends IsMisspelt<R[K], CT> ? K : never }[keyof R]

/**
 * Refuses a dimension in which a value has no key that is a CSS property: a
 * misspelling. (A key that the component reads in its own `.styles()` may stand
 * beside others.) `unknown` if all is well, so `P & CheckedDimension<P, CT>` is
 * `P`. Nothing is refused while the keys are unknown (`StylesDefault` is `{}`).
 */
export type CheckedDimension<P, CT> = [keyof CT] extends [never]
  ? unknown
  : [MisspeltIn<P extends (...args: any) => infer R ? R : P, CT>] extends [never]
    ? unknown
    : [
        'No key of this style is a CSS property',
        MisspeltIn<P extends (...args: any) => infer R ? R : P, CT>,
      ]

/** The keys of a style that `CT` has as `never`: names that draw nothing. */
type RefusedIn<V, CT> = {
  [K in Extract<keyof V, keyof CT>]: [Exclude<CT[K], undefined>] extends [never] ? K : never
}[Extract<keyof V, keyof CT>]

/**
 * Refuses a base look with a key that draws nothing, also in a pseudo group.
 * A base look may have any key of its own, so nothing else is checked.
 */
export type CheckedTheme<P, CT> = [
  | RefusedIn<P, CT>
  | { [G in Extract<keyof P, PseudoGroup>]: RefusedIn<P[G], CT> }[Extract<keyof P, PseudoGroup>],
] extends [never]
  ? unknown
  : [
      'These keys draw nothing',
      (
        | RefusedIn<P, CT>
        | { [G in Extract<keyof P, PseudoGroup>]: RefusedIn<P[G], CT> }[Extract<
            keyof P,
            PseudoGroup
          >]
      ),
    ]

/** The same for what each `.params()` mapper returns. */
export type CheckedParams<P, CT> = CheckedDimension<
  { [K in keyof P]: P[K] extends (...args: any) => infer R ? R : never },
  CT
>

/**
 * A `.params()` mapper: one caller-chosen value (plus the app theme and the
 * `mode(light, dark)` helper) to a theme slice.
 */
export type ParamMapper<TH = any, CT = any> = (
  value: any,
  theme: TH,
  mode: ThemeModeCallback,
) => DimensionStyle<CT>

/**
 * The prop a `.params()` mapper gets: its value type, or one per breakpoint
 * (mobile-first array, `null` = keep the smaller breakpoint's value, or a
 * breakpoint object). The framework splits a responsive value; the mapper
 * always sees one value.
 */
export type ParamValue<V> =
  | V
  | readonly (V | null | undefined)[]
  | Partial<Record<BreakpointKeys, V | null | undefined>>

export type ParamProps<P extends Record<string, ParamMapper>> = {
  [K in keyof P]?: ParamValue<Parameters<P[K]>[0]> | undefined
}

export type DimensionResult<CT, T = any> = Record<
  string,
  | boolean
  | null
  | DimensionStyle<CT>
  | ((theme: CT, appTheme: T, mode: ThemeModeCallback, css: Css) => DimensionStyle<CT>)
>

export type DimensionObj<CT, T = any> = DimensionResult<CT, T>

export type DimensionCb<T, CT> = (
  theme: T,
  mode: ThemeModeCallback,
  css: Css,
) => DimensionResult<CT, T>

export type DimensionCallbackParam<T, CT> = DimensionObj<CT, T> | DimensionCb<T, CT>

export type DimensionReturn<P, A> = P extends TObj ? A & P : A

export type TDKP = Record<string, unknown>

export type DimensionProps<
  K extends DimensionValue,
  D extends Dimensions,
  P extends CallBackParam,
  DKP extends TDKP,
> = {
  [I in ExtractDimensionKey<D[keyof D]>]: I extends ExtractDimensionKey<K>
    ? ExtractNullableDimensionKeys<Spread<[DKP[I], NullableKeys<ReturnCbParam<P>>]>>
    : DKP[I]
}

type DimensionTypesHelper<D extends Dimensions, DKP extends TDKP> = {
  [I in ExtractDimensionKey<D[keyof D]> & keyof DKP]: keyof DKP[I]
}

/**
 * The props of the dimensions that have values. After the first dimension call
 * the keys of ALL dimensions are in `DKP`, the others with the type `unknown`.
 * Those are left out, so a prop of the wrapped component with that name stays.
 * Only a dimension that declares `multi` takes a list; the runtime ignores a
 * list for any other.
 */
export type DimensionObjAttrs<D extends Dimensions, DKP extends TDKP> = {
  -readonly [K in keyof D as DimensionPropWithValues<D[K], DKP>]: ExtractDimensionMulti<
    D[K]
  > extends true
    ? DimensionKeywords<D[K], DKP> | Array<DimensionKeywords<D[K], DKP>>
    : DimensionKeywords<D[K], DKP>
}

type DimensionKeywords<
  V extends DimensionValue,
  DKP extends TDKP,
> = keyof DKP[ExtractDimensionKey<V>]

type DimensionPropWithValues<V extends DimensionValue, DKP extends TDKP> = [
  DimensionKeywords<V, DKP>,
] extends [never]
  ? never
  : ExtractDimensionKey<V> & keyof DKP

export type DimensionBooleanAttrs<D extends Dimensions, DKP extends TDKP> = Partial<
  Record<ValueOf<DimensionTypesHelper<D, DKP>>, boolean>
>

/**
 * A dimension PROP also accepts an ACCESSOR (`state={() => cond ? 'a' : 'b'}`).
 *
 * `calculateStylingAttrs` resolves a function-valued dimension prop at read time
 * (`typeof rawProp === 'function' ? rawProp() : rawProp`, see utils/attrs.ts) —
 * that landed with the INLINE-signal fix so a reactive dimension re-resolves
 * inside rocketstyle's own computed, with no remount. The runtime shipped, but
 * this type never widened to match, so the very form the fix exists to support
 * failed to typecheck and call sites needed a cast.
 *
 * Applied ONLY to the props-facing type — never to `ExtractDimensions`, which is
 * the RESOLVED shape behind `$$rocketstyle` and the `.config()` callback, where a
 * function is genuinely not a valid value.
 *
 * Widening only ever ACCEPTS more, so no existing call site can break.
 */
type WithDimensionAccessor<T> = { [K in keyof T]: T[K] | (() => T[K]) }

/**
 * A multi-value dimension list may hold falsy entries, skipped at runtime
 * (`calculateStylingAttrs`), so a modifier composes conditionally:
 * `multiple={['threeUp', compact() && 'dense']}`. Props-facing only, like the
 * accessor widening above; the resolved shape keeps the clean list.
 */
type Falsy = false | null | undefined | 0 | ''

type WithFalsyEntries<T> = {
  [K in keyof T]:
    | T[K]
    | ([Extract<T[K], readonly unknown[]>] extends [never]
        ? never
        : Extract<T[K], readonly unknown[]> extends readonly (infer E)[]
          ? ReadonlyArray<E | Falsy>
          : never)
}

export type ExtractDimensionProps<
  D extends Dimensions,
  DKP extends TDKP,
  UB extends boolean,
> = UB extends true
  ? Partial<
      WithDimensionAccessor<
        WithFalsyEntries<
          ExtractNullableDimensionKeys<DimensionObjAttrs<D, DKP> & DimensionBooleanAttrs<D, DKP>>
        >
      >
    >
  : Partial<
      WithDimensionAccessor<
        WithFalsyEntries<ExtractNullableDimensionKeys<DimensionObjAttrs<D, DKP>>>
      >
    >

export type ExtractDimensions<
  D extends Dimensions,
  DKP extends TDKP,
> = ExtractNullableDimensionKeys<DimensionObjAttrs<D, DKP>>
