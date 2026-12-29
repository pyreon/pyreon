import type { Binding, BOUND, ExprIR } from '@pyreon/native-compiler/plugin-api'

export interface AttrsComponentIR {
  name: string
  tag: string
  /** What `tag` stands for. */
  readonly [BOUND]: Binding | undefined
  defaultAttrs: { name: string; value: ExprIR }[]
}
