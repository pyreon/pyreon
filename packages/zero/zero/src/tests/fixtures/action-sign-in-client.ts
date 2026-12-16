/**
 * Browser half of the cross-origin sign-in fixture: the two framework callers
 * that `fetch` an action, exposed to the driving test. Bundled by
 * `action-sign-in-server.ts`.
 */
import { _actionStub } from '../../internal'
import { useSubmission } from '../../form'

const save = _actionStub<{ saved: boolean }>('save')
const target = globalThis as unknown as Record<string, () => Promise<unknown>>

target.callDirect = () => save({})
target.submitForm = () => useSubmission(save).submit({ a: '1' })
