/**
 * What a name in the parsed app stands for. The parser settles it from the file's scopes and imports
 * (`binding-resolve.ts`) and leaves the answer on the node, so no later step has to compare names.
 *
 * Read it with `bindingOf`. An identifier and an element always have one; a `member` has one where it reads an export off
 * a namespace import (`P.Stack`, `R.signal`). `undefined` means that a step built the node without saying what it is: a
 * mistake of the compiler, never an answer about the app.
 *
 * The node's own `name` or `tag` is what the output says, and later steps rename it. The binding keeps what the app
 * declares and wrote.
 *
 * The compiler makes nodes of its own: `madeIdentifier` and `madeElement` say so. A node that takes the place of one the
 * app wrote, and still means the same, keeps that one's binding (`boundIdentifier`, `{ ...node }`, `cloneIr`).
 */
import type { ExprIR, IdentifierIR, JsxElementIR } from './types'

/** What a declaration of the app is. `module` is a whole file (`import * as ui`), `unknown` one that cannot be read. */
export type AppDeclaration = 'component' | 'function' | 'hook' | 'store' | 'endpoint' | 'class' | 'value' | 'type' | 'module' | 'unknown'

/** `written` is the name as the author wrote it, before any renaming: the one a message shows. */
export type Binding = { readonly written: string } & Meaning

export type Meaning =
  /** Nothing in the file declares it: `Math`, `arguments`, or a mistake. */
  | { readonly kind: 'free' }
  /** `<div>` */
  | { readonly kind: 'tag' }
  /** A parameter, a variable or a type parameter inside the file. */
  | {
      readonly kind: 'local'
      /** Where it is declared, counted in the parsed text: two variables of one name differ in it. `this` has none. */
      readonly at?: number | undefined
    }
  /** An export of a package: `module` and `name` are of the package that declares it, `from` is the path in the import. */
  | {
      readonly kind: 'package'
      readonly module: string
      /** The exported name; `*` is the whole package, `Dialog.Title` a property of an export. */
      readonly name: string
      /** Without one it is an element that the Vite plugin imports by itself. */
      readonly from?: string | undefined
    }
  /** A declaration at the top level of a file of the app: of this one, or of the one the import leads to in the end. */
  | {
      readonly kind: 'app'
      /** The declaring file; `undefined` when the import leads to none. */
      readonly file: string | undefined
      readonly name: string
      readonly is: AppDeclaration
      /** The path in the import; a declaration of this file has none. */
      readonly from?: string | undefined
      /** The file only declares it (`declare function ring(): void`): the native project has it, under this name. */
      readonly native?: true | undefined
    }
  /** The compiler made the node, and vouches for `name` in what it writes. */
  | { readonly kind: 'made'; readonly name: string }

/** The key of a node's binding. A copy of the node (`{ ...node }`) has it, a hash or a walk of its fields does not see it. */
export const BOUND: unique symbol = Symbol.for('pyreon.native.binding')

/** What `node` stands for. */
export function bindingOf(node: ExprIR): Binding | undefined {
  return (node as { readonly [BOUND]?: Binding | undefined })[BOUND]
}

/** The name `name`, which stands for `binding`: that of the node it replaces, or the one the parser settled. */
export const boundIdentifier = (name: string, binding: Binding | undefined): IdentifierIR => ({ kind: 'identifier', name, [BOUND]: binding })

const made = (name: string, written = name): Binding => ({ kind: 'made', name, written })

/** An element that stands for `binding`: that of the one it replaces, or of the name it is made from. */
export const boundElement = (tag: string, binding: Binding | undefined, attrs: JsxElementIR['attrs'], children: JsxElementIR['children']): JsxElementIR => ({
  kind: 'jsx-element',
  tag,
  attrs,
  children,
  [BOUND]: binding,
})

/**
 * What an element stands for where it is looked up. One with another tag than the app gave it (`{ ...el, tag: 'Stack' }`) is
 * the element that a plugin built from the app's, also where the plugin does not say so.
 */
export function elementBinding(e: JsxElementIR): Binding {
  const binding = bindingOf(e)
  const isTagOfApp = binding !== undefined && (binding.written === e.tag || ('name' in binding && binding.name === e.tag))

  return isTagOfApp ? binding : made(e.tag, binding?.written)
}

/** A name that the compiler makes: a runtime function, a variable of the code it writes. */
export const madeIdentifier = (name: string): IdentifierIR => boundIdentifier(name, made(name))

/** An element that the compiler makes. `instead` is the one the app wrote (`<Element>` for a made `<Stack>`): messages name it. */
export const madeElement = (tag: string, attrs: JsxElementIR['attrs'], children: JsxElementIR['children'], instead?: JsxElementIR): JsxElementIR =>
  boundElement(tag, made(tag, instead && bindingOf(instead)?.written), attrs, children)
