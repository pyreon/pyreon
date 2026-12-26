import { hasGetterProps } from '../utils'
import { EMPTY_ELEMENTS, INLINE_ELEMENTS } from './constants'

type GetValue = (tag?: string) => boolean

/** Checks whether the given HTML tag is an inline-level element, used to determine sub-tag nesting. */
export const isInlineElement: GetValue = (tag) => {
  if (tag && tag in INLINE_ELEMENTS) return true
  return false
}

const CONTENT_KEYS = ['children', 'content', 'label', 'beforeContent', 'afterContent'] as const
const HTML_KEYS = ['dangerouslySetInnerHTML', 'innerHTML'] as const

/**
 * Content that is given as HTML: the element then has no children, and no box of ours around them. HTML that can change
 * may come later, so its place is kept unless there is other content to show.
 */
export const hasHtmlContent = (props: object): boolean => {
  const { dangerouslySetInnerHTML, innerHTML } = props as { dangerouslySetInnerHTML?: unknown; innerHTML?: unknown }

  return (
    !!dangerouslySetInnerHTML ||
    innerHTML != null ||
    (hasGetterProps(props, HTML_KEYS) && !CONTENT_KEYS.some((key) => key in props))
  )
}

/** Checks whether the given HTML tag is a void element that cannot have children. */
export const getShouldBeEmpty: GetValue = (tag) => {
  if (tag && tag in EMPTY_ELEMENTS) return true
  return false
}
