// A small app with one route, for the tests of what a route's code can run.

import { createModuleIndex } from '../module-index'
import { transform } from './first-party-plugins'

export const TARGETS = ['swift', 'kotlin'] as const
export type Target = (typeof TARGETS)[number]
export type Files = Readonly<Record<string, string>>

const HEAD = `import { Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
const authed = signal(false)
function Home() { return <Text>home</Text> }
`

/** `/app/api.ts`: a function that leaves the page, and one that does not. */
export const NEED = `import { redirect } from '@pyreon/router'
import { signal } from '@pyreon/reactivity'
export const user = signal('')
export function need(): void { if (user() === '') redirect('/login') }
export const items = async () => (await fetch('/items')).json()
`

/** An app whose table has `route`, after the module code `top`. */
export const app = (route: string, top = ''): string => `${HEAD}${top}
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home }, ${route}] })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`

/** The route's loader is the expression `loader`. */
export const withLoader = (loader: string, top = ''): string => app(`{ path: '/admin', component: Home, loader: ${loader} }`, top)

/** The route's page runs `statement`, and shows `shown`. */
export const withPage = (statement: string, top = '', shown = '<Text>secret</Text>'): string =>
  app("{ path: '/admin', component: Page }", `${top}\nfunction Page() {\n  ${statement}\n  return ${shown}\n}`)

/** The route's guard is the expression `guard`. */
export const withGuard = (guard: string, top = ''): string => app(`{ path: '/admin', component: Home, beforeEnter: ${guard} }`, top)

/** Compile every file of the app that a build compiles; the warnings of all of them. */
export function compileApp(source: string, target: Target, more: Files = {}, others: readonly string[] = []): string {
  const files: Files = { '/app/api.ts': NEED, ...more, '/app/App.tsx': source }
  const compiled = Object.keys(files).filter((path) => path.endsWith('.tsx') && !others.includes(path))
  const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: compiled, otherModules: others })

  return compiled.flatMap((path) => transform(files[path]!, { target, filename: path, moduleIndex }).warnings).join('\n')
}
