import type { CalloutType } from '../components/Callout'

const TITLES: Record<CalloutType, string> = {
  tip: 'Tip',
  warning: 'Warning',
  danger: 'Danger',
  info: 'Info',
  note: 'Note',
}

/**
 * The title of a callout, for the page and for the feed: its own one or the name of its type. A title is plain text,
 * but authors write inline code in it (`:::tip{title="\`by\`, not \`key\`"}`). Backtick spans are the parts with
 * `code`; an unmatched backtick stays literal.
 */
export function calloutTitle(type: CalloutType, own: string | undefined): readonly { code: boolean; text: string }[] {
  const title = own ?? TITLES[type]
  const parts: { code: boolean; text: string }[] = []
  const re = /`([^`]+)`/g
  let last = 0
  for (let m = re.exec(title); m; m = re.exec(title)) {
    if (m.index > last) parts.push({ code: false, text: title.slice(last, m.index) })
    parts.push({ code: true, text: m[1]! })
    last = m.index + m[0].length
  }
  if (last < title.length) parts.push({ code: false, text: title.slice(last) })

  return parts
}
