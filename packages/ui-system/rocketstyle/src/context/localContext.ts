import { createContext, useContext } from '@pyreon/core'
import type { PseudoState } from '../types/pseudo'

type LocalContext = Partial<
  {
    pseudo: PseudoState
  } & Record<string, string>
>

/**
 * Local context for propagating pseudo-state (hover, focus, pressed)
 * and additional styling attributes from a parent provider component
 * to its rocketstyle children.
 */
const localContext = createContext<() => LocalContext>(() => ({}))

const EMPTY_CTX = { pseudo: {} } as LocalContext

const readEmpty = (): LocalContext => EMPTY_CTX

/**
 * Reads what a `consumer` callback takes from the parent provider's context;
 * without a consumer, the defaults. Returns an ACCESSOR: the callback runs on
 * every call, so the parent state it reads (`pseudo.hover ? … : …`) is tracked
 * where the result is used and the child follows it.
 */
type UseLocalContext = (consumer: any) => () => LocalContext
export const useLocalContext: UseLocalContext = (consumer) => {
  if (!consumer) return readEmpty
  const ctx = useContext(localContext)

  return () => ({ pseudo: {}, ...consumer((callback: any) => callback(ctx())) })
}

export { localContext }

export default localContext
