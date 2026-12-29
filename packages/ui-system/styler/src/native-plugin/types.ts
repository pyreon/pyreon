import type { Binding, BOUND, ExprIR } from '@pyreon/native-compiler/plugin-api'

export interface StyledComponentIR {
  /** The `const X = …` binding name (the JSX tag used at call sites). */
  name: string
  /** The wrapped canonical primitive tag (`Stack`, `Text`, …). */
  tag: string
  /** What `tag` stands for. */
  readonly [BOUND]: Binding | undefined
  /** The static CSS body as a style object (camelCase keys, literal values). */
  styleObject: Extract<ExprIR, { kind: 'object' }>
}
