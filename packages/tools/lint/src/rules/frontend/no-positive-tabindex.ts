import type { Rule } from '../../types'
import { getSpan } from '../../utils/ast'
import { isDomElement } from '../../utils/fix'

/**
 * Opt-in frontend best-practice rule (fixable).
 *
 * A positive `tabIndex` (1, 2, …) pulls the element to the FRONT of the
 * keyboard tab order, ahead of every natural-order element on the page.
 * This almost always produces a confusing, unmaintainable focus
 * sequence. Use `0` (focusable, in natural DOM order) or `-1`
 * (focusable only programmatically). The autofix rewrites the value to
 * `0`.
 *
 * Handles both shapes:
 *   - `tabIndex={3}`   → JSXExpressionContainer → Literal (number)
 *   - `tabindex="3"`   → Literal (string)
 */
export const noPositiveTabindex: Rule = {
  meta: {
    id: 'pyreon/no-positive-tabindex',
    category: 'frontend',
    description: 'Disallow a positive `tabIndex` — it breaks natural keyboard focus order. Use 0 or -1.',
    severity: 'warn',
    // On by DEFAULT: an unambiguous WCAG failure with an ecosystem
    // counterpart in oxlint's `correctness` tier (jsx-a11y/tabindex-no-positive).
    // Shipping it opt-in meant a fresh Pyreon app had no a11y checking at all.
    fixable: true,
    schema: { exemptPaths: 'string[]' },
  },
  create(context) {
    return {
      JSXOpeningElement(opening: any) {
        for (const attribute of opening.attributes) check(opening, attribute)
      },
    }

    function check(opening: any, attribute: any): void {
      const name = attribute.name?.name
      if (name !== 'tabIndex' && name !== 'tabindex') return
      // `tabindex="3"` or `tabIndex={3}`. Another expression is not known here.
      const isText = attribute.value?.type === 'Literal'
      const literal = isText ? attribute.value : attribute.value?.expression
      if (literal?.type !== 'Literal' || typeof literal.value !== (isText ? 'string' : 'number')) return
      const index = Number(literal.value)
      if (!Number.isInteger(index) || index <= 0) return

      const span = getSpan(literal)

      context.report({
        message:
          'Positive `tabIndex` breaks natural focus order — use `0` (focusable in DOM order) or `-1` (programmatic only).',
        span,
        ...(isDomElement(opening) && { fix: { span, replacement: isText ? '"0"' : '0' } }),
      })
    }
  },
}
