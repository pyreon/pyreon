/**
 * The page follows a sign-out in another tab (@pyreon/reactivity's
 * reset-tabs.ts). A module of its own: an islands-only page loads it on demand,
 * and a dynamic import of the package entry would bring all of that entry.
 */
import { _followSignOuts } from '@pyreon/reactivity/internal'

export const followSignOuts = (): void => _followSignOuts()
