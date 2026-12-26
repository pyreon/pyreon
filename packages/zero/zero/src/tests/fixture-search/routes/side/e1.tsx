// The validator depends on a side effect of an import only the page uses.
import { defineSearch } from '@pyreon/router'
import { pluginName } from '../../shared/plugin'
import { allowed } from '../../shared/registry'

export const meta = { title: pluginName }
export const search = defineSearch((r: Record<string, string>) => ({ sort: allowed.includes(r.sort ?? '') ? r.sort : 'asc' }))

export default function E1() {
  return null
}
