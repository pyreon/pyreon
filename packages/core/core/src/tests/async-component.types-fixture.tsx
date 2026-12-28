/**
 * Type-only fixture: which functions JSX accepts as a component. Checked by
 * `tsc --noEmit` (core's vitest config has no JSX transform, so no test imports
 * it). At run time `renderToString` awaits an async component, and `mount` shows
 * it when its promise settles.
 */
import type { VNodeChild } from '../types'
import type {} from '../jsx-runtime'

interface PageProps {
  id: number
}

async function Page(props: PageProps) {
  const title = await Promise.resolve(`Page ${props.id}`)
  return <h1>{title}</h1>
}

const Sidebar = async () => <aside>Menu</aside>
const Nothing = async () => null
const List = (): Promise<VNodeChild[]> => Promise.resolve([<li>one</li>, 'two'])

export const page = <Page id={1} />
export const sidebar = <Sidebar />
export const nothing = <Nothing />
export const list = <List />

// @ts-expect-error the props of an async component are checked
export const wrongProps = <Page id="1" />

const Plain = () => ({ title: 'not a vnode' })
const Dates = (): number[] | Date => new Date(0)
const AsyncPlain = async () => ({ title: 'not a vnode' })
const AsyncDate = async () => new Date(0)

// @ts-expect-error a plain object cannot be rendered
export const plain = <Plain />
// @ts-expect-error a Date cannot be rendered
export const dates = <Dates />
// @ts-expect-error nor when it comes from a promise
export const asyncPlain = <AsyncPlain />
// @ts-expect-error nor when it comes from a promise
export const asyncDate = <AsyncDate />
