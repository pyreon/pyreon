import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as dom from '@pyreon/runtime-dom'

/** The component `source` as the compiler of Pyreon writes it for a browser, with a template. `scope` has the names that it uses. */
export function compiled(source: string, scope: Record<string, unknown> = {}): ComponentFn {
  const names: Record<string, unknown> = { ...reactivity, ...dom, ...core, ...scope }
  // The names of the imports, `{ a as b }` too, are arguments here.
  const { code } = transformJSX(`const Shows = ${source}`, 'case.tsx')
  const body = code.replace(/^import\s(.*)$/gm, (_line, list: string) => {
    for (const [, from, to] of list.matchAll(/(\w+) as ([\w$]+)/g)) names[to!] = names[from!]

    return ''
  })

  return new Function(...Object.keys(names), `${body}\nreturn Shows`)(...Object.values(names)) as ComponentFn
}
