// A page-only import whose top-level side effect the validator depends on.
import { allowed } from './registry'

allowed.push('desc')
export const pluginName = 'plugin'
