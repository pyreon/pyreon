/** `class` and `style` of `<RichText>` follow a value that changes after mount (`@pyreon/test-utils/follows`). */
import type { ComponentFn } from '@pyreon/core'
import { follows, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { RichText } from '../components/rich-text'
import type { RichTextProps } from '../types'

/** An editor that writes its text into the element it is mounted into. */
const editor = (text: string) => ({ _mount: async (el: HTMLElement) => el.append(text) })

it('<RichText>', async () => {
  const samples: Samples<RichTextProps> = {
    instance: { once: [editor('one'), editor('two')] },
    class: ['one', 'two'],
    style: ['color: red', 'color: blue'],
  }
  expect(summary(await follows<RichTextProps>(RichText as unknown as ComponentFn, samples, { props: { instance: editor('one') } }))).toEqual([])
})
