/**
 * Every renderer that builds a string takes time linear in the length of a
 * text, address, table cell or code block, and so does the worksheet name of
 * the Excel renderer.
 */
import { superLinearInput } from '@pyreon/test-utils/regex-steps'
import { Code, Document, Heading, Image, Link, List, ListItem, Page, Quote, Table, Text } from '../nodes'
import { confluenceRenderer } from '../renderers/confluence'
import { csvRenderer } from '../renderers/csv'
import { discordRenderer } from '../renderers/discord'
import { emailRenderer } from '../renderers/email'
import { googleChatRenderer } from '../renderers/google-chat'
import { htmlRenderer } from '../renderers/html'
import { jsonlRenderer, jsonRenderer } from '../renderers/json'
import { markdownRenderer } from '../renderers/markdown'
import { notionRenderer } from '../renderers/notion'
import { slackRenderer } from '../renderers/slack'
import { svgRenderer } from '../renderers/svg'
import { teamsRenderer } from '../renderers/teams'
import { telegramRenderer } from '../renderers/telegram'
import { textRenderer } from '../renderers/text'
import { whatsappRenderer } from '../renderers/whatsapp'
import { toSheetName } from '../renderers/xlsx'
import type { DocNode } from '../types'

const RENDERERS = {
  confluenceRenderer,
  csvRenderer,
  discordRenderer,
  emailRenderer,
  googleChatRenderer,
  htmlRenderer,
  jsonRenderer,
  jsonlRenderer,
  markdownRenderer,
  notionRenderer,
  slackRenderer,
  svgRenderer,
  teamsRenderer,
  telegramRenderer,
  textRenderer,
  whatsappRenderer,
}

/** A document that has `value` wherever a caller can put a string. */
const documentOf = (value: string): DocNode =>
  Document({
    title: value,
    children: Page({
      children: [
        Heading({ children: value }),
        Text({ color: value, children: value }),
        Link({ href: value, children: value }),
        Image({ src: value, alt: value, caption: value }),
        Table({ columns: [value], rows: [[value]], caption: value }),
        List({ children: ListItem({ children: value }) }),
        Code({ language: value, children: value }),
        Quote({ children: value }),
      ],
    }),
  })

// Counting the steps of a value with many patterns takes about a second of CPU time.
describe('the renderers take linear time', { timeout: 60_000 }, () => {
  it.each(Object.entries(RENDERERS))('%s', (_name, renderer) => {
    // These renderers have no asynchronous step, so the call runs every pattern.
    expect(superLinearInput((value) => void renderer.render(documentOf(value)), ['\n - a', '1. b'], { size: 32 })).toBeNull()
  })

  it('the worksheet name', () => {
    expect(superLinearInput((name) => toSheetName(name, 0, new Set()), ["'a' b"])).toBeNull()
  })
})

describe('the worksheet name', () => {
  it('loses the apostrophes at its ends and keeps the others', () => {
    const names = ["'a'", "''it's'' ", "'", "' b '", "a'"].map((name) => toSheetName(name, 0, new Set()))

    expect(names).toEqual(['a', "it's", 'Sheet 1', 'b', 'a'])
  })
})

describe('the start of a line in a Discord message', () => {
  it('is escaped after spaces and blank lines', async () => {
    const message = await discordRenderer.render(Text({ children: '# a\n\n  - b\r\n\t> c\u2028+ d\ne - f' }))
    const { embeds } = JSON.parse(message as string) as { embeds: { description: string }[] }

    expect(embeds[0]?.description).toBe('\\# a\n\n  \\- b\r\n\t\\> c\u2028\\+ d\ne - f')
  })
})
