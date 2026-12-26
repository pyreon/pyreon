/**
 * A module and its syntax tree, for the passes that ask what the module does.
 *
 * Text can say that there is nothing to look for (`code.includes(…)`), never
 * what is there: a URL in JSX text looks like a comment, a commented-out line
 * looks like code. So a pass checks the text first and asks the tree when
 * there may be something, and all passes over the same text share one parse.
 */
import type { Node, Program } from 'oxc-parser'
import { langOf } from './ast-rewrite'
import { parseOxc } from './oxc-parse'

export class ModuleSyntax {
  readonly code: string
  readonly id: string
  #program: Program | null | undefined

  constructor(code: string, id: string) {
    this.code = code
    this.id = id
  }

  /** The syntax tree, or `null` when the module does not parse. Parsed on the first read. */
  get program(): Program | null {
    if (this.#program === undefined) this.#program = parse(this.code, this.id)

    return this.#program
  }

  /** The syntax of `code` in the same module: this object while the text is the same. */
  withCode(code: string): ModuleSyntax {
    return code === this.code ? this : new ModuleSyntax(code, this.id)
  }
}

function parse(code: string, id: string): Program | null {
  const file = id.split('?')[0]!
  // A `.pyreon` module is TSX to the compiler.
  const lang = file.endsWith('.pyreon') ? 'tsx' : langOf(file)
  // oxc reports a syntax error in `errors` rather than throwing.
  const parsed = parseOxc(file, code, { sourceType: 'module', lang })

  return parsed.errors.length > 0 ? null : parsed.program
}

/** What is left of a value without the parentheses and type assertions around it. */
export function bareValue(value: Node): Node {
  let node = value
  while (
    node.type === 'ParenthesizedExpression' ||
    node.type === 'TSAsExpression' ||
    node.type === 'TSSatisfiesExpression' ||
    node.type === 'TSNonNullExpression' ||
    node.type === 'TSTypeAssertion'
  ) {
    node = node.expression
  }

  return node
}
