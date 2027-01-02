// @vitest-environment happy-dom
/**
 * Every prop of `<FileDrop>` and `<FilePicker>` follows a value that changes after mount: the page then looks like a page
 * mounted with the new value, written as JSX (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`).
 */
import type { ComponentFn } from '@pyreon/core'
import { follows, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { FileDrop, type FileIntakeProps, FilePicker } from '../components'

const later = 'read when files arrive'

const samples: Samples<FileIntakeProps> = {
  label: ['Add a picture', 'Add a film'],
  labelledby: ['one', 'two'],
  pending: [true, false],
  class: ['one', 'two'],
  liveClass: ['one', 'two'],
  live: [true, false],
  children: ['one', 'two'],
  rejected: 'called when a file was refused',
  accept: [['.png'], ['.png', 'image/jpeg']],
  multiple: [true, false],
  disabled: [true, false],
  directories: [true, false],
  paste: 'read when something is pasted',
  rules: later,
  onFiles: later,
  onReject: later,
}

it('<FileDrop>', async () => {
  expect(summary(await follows<FileIntakeProps>(FileDrop as ComponentFn, samples))).toEqual([])
})

it('<FilePicker>', async () => {
  const picker = { ...samples, labelledby: 'only for a zone' }
  expect(summary(await follows<FileIntakeProps>(FilePicker as ComponentFn, picker))).toEqual([])
})
