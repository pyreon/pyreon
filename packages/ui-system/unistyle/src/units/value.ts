import stripUnit from './stripUnit'

type CssUnits =
  | 'px'
  | 'rem'
  | '%'
  | 'em'
  | 'ex'
  | 'cm'
  | 'mm'
  | 'in'
  | 'pt'
  | 'pc'
  | 'ch'
  | 'vh'
  | 'vw'
  | 'vmin'
  | 'vmax'

const isNotValue = (val: unknown) => !val && val !== 0

export type Value = (
  param: string | number | null | undefined,
  rootSize?: number,
  outputUnit?: CssUnits,
) => string | number | null

const value: Value = (param, rootSize = 16, outputUnit = 'rem'): string | number | null => {
  if (isNotValue(param)) return null

  // After the guard above, param is guaranteed to be string | number (non-null)
  const p = param as string | number

  const [val, unit] = stripUnit(p as string, true)
  /* v8 ignore next — defensive isNotValue guard; covered by earlier checks */
  if (isNotValue(val)) return null
  if (val === 0 || typeof val === 'string') return p

  // rem and em are relative to a font size, so a number of px is divided by it.
  // Any other unit is what the number already means.
  const relative = outputUnit === 'rem' || outputUnit === 'em'
  if (relative && rootSize && (!unit || unit === 'px')) return `${val / rootSize}${outputUnit}`

  return unit ? p : `${val}${outputUnit}`
}

export default value
