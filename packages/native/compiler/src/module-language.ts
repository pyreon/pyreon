// How a file of the app is parsed. `<T>(x: T) => x` and `<T>x` are code in a `.ts` file and start an element in a `.tsx`
// one, and a file that is parsed as the wrong one comes back empty: what it exports is as if it were not there.

import { parseSync, type ParseResult } from 'oxc-parser'

const langOf = (path: string): 'ts' | 'tsx' => (/\.[cm]?ts$/.test(path) ? 'ts' : 'tsx')

/** `source` as the file at `path`. */
export const parseModule = (path: string, source: string): ParseResult => parseSync(path, source, { sourceType: 'module', lang: langOf(path) })
