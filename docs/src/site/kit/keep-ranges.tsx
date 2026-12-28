import type { VNodeChild } from '@pyreon/core'
import { txt } from './bases'
import { renderInline } from './type'

/** A numeric range ("2.5–8.7×") and a day ("2026-12-24") stay on one line: a wrapped caption never breaks them at the dash. */
const NoBreak = txt.config({ name: 'StatNoBreak' }).attrs({ tag: 'span' }).theme(() => ({ whiteSpace: 'nowrap' }))

const RANGE = /(\d{4}-\d{2}-\d{2}|\d[\d.,]*\s?–\s?\d[\d.,]*\s?[×%]?)/

/** `renderInline`, with every numeric range and every day in its text kept on one line. */
export function keepRanges(source: string): VNodeChild[] {
  const out: VNodeChild[] = []
  for (const c of renderInline(source)) {
    if (typeof c !== 'string') {
      out.push(c)
      continue
    }
    // split() with a capture group: the ranges and days sit at the odd indices.
    c.split(RANGE).forEach((part, i) => {
      if (part !== '') out.push(i % 2 === 1 ? <NoBreak>{part}</NoBreak> : part)
    })
  }
  return out
}
