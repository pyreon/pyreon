/** What both sides of the hydration test render: `locale-server.ts` in bun, the browser test in Chromium. */
import type { VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { locale, provideLocale } from '../../index'

const date = new Date(Date.UTC(2026, 11, 24, 12))

export const Label = () => h('p', null, () => new Intl.DateTimeFormat(locale(), { dateStyle: 'full', timeZone: 'UTC' }).format(date))

export const Root = (props: { tag: string; children?: VNodeChild }) => {
  provideLocale(props.tag)

  return props.children as VNodeChild
}
