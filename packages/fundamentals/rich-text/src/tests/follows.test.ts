/** `class` and `style` of `<RichText>` follow a value that changes after mount (`@pyreon/test-utils/follows`). */
import type { ComponentFn } from '@pyreon/core'
import { follows, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { RichText } from '../components/rich-text'
import type { RichTextProps } from '../types'

it('<RichText>', async () => {
  const samples: Samples<RichTextProps> = {
    instance: 'the editor that it shows, mounted once',
    class: ['one', 'two'],
    style: ['color: red', 'color: blue'],
  }
  const instance = { _mount: () => Promise.resolve() }
  expect(summary(await follows<RichTextProps>(RichText as unknown as ComponentFn, samples, { props: { instance } }))).toEqual([])
})
