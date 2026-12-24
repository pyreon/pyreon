import { EMPTY_ELEMENTS, INLINE_ELEMENTS } from './constants'

type GetValue = (tag?: string) => boolean

/** Checks whether the given HTML tag is an inline-level element, used to determine sub-tag nesting. */
export const isInlineElement: GetValue = (tag) => {
  if (tag && tag in INLINE_ELEMENTS) return true
  return false
}

/** Content that is given as HTML: the element then has no children, and no box of ours around them. */
export const hasHtmlContent = (props: object): boolean => {
  const { dangerouslySetInnerHTML, innerHTML } = props as { dangerouslySetInnerHTML?: unknown; innerHTML?: unknown }

  return !!dangerouslySetInnerHTML || innerHTML != null
}

/** Checks whether the given HTML tag is a void element that cannot have children. */
export const getShouldBeEmpty: GetValue = (tag) => {
  if (tag && tag in EMPTY_ELEMENTS) return true
  return false
}
