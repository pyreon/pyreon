import { type ObjectProperty, Visitor } from 'oxc-parser'
import type { ModuleSyntax } from './module-syntax'

/**
 * Whether the module may pass the sanitized `innerHTML` prop to an element.
 *
 * The prop can take any way there: a JSX attribute, an object that is spread
 * or given to `h()`, a component's props. All of them write the name down as
 * a name of a property, so any such name counts, in an object, a class, a
 * type or a string. Two uses of the word do not: a property of a DOM node
 * (`el.innerHTML = ''`), which is not sanitized, and a variable, which is no
 * prop until something names it one.
 *
 * In doubt, as for a module that does not parse, the answer is yes. An import
 * too many costs less than 1 kB gzipped, a missing one leaves the page empty
 * in a browser without a sanitizer of its own.
 */
export function mayPassInnerHtml(module: ModuleSyntax): boolean {
  if (!module.code.includes('innerHTML')) return false
  if (!module.program) return true
  let found = false
  const property = ({ key, computed }: Pick<ObjectProperty, 'key' | 'computed'>): void => {
    if (!computed && key.type === 'Identifier' && key.name === 'innerHTML') found = true
  }
  new Visitor({
    JSXAttribute({ name }) {
      const last = name.type === 'JSXNamespacedName' ? name.name : name
      if (last.name === 'innerHTML') found = true
    },
    Property: property,
    PropertyDefinition: property,
    MethodDefinition: property,
    TSPropertySignature: property,
    TSMethodSignature: property,
    // A quoted key, a computed one, or a name on its way to become a key.
    Literal({ value }) {
      if (value === 'innerHTML') found = true
    },
  }).visit(module.program)

  return found
}
