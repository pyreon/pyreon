import type { RevalidateExport } from '@pyreon/compiler/fs-route-convention'
import { revalidateExportProblem } from '@pyreon/compiler/fs-route-convention'

/** The `[Pyreon]` build error for a route whose `revalidate` export is not a valid value. */
export function invalidRevalidateError(filePath: string, result: Exclude<RevalidateExport, { status: 'value' }>): Error {
  return new Error(`[Pyreon] Route "${filePath}": ${revalidateExportProblem(result)}`)
}
