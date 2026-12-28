// pyreon-lint-disable-file pyreon/prefer-isserver -- the drag end listeners live on window and are removed when the drag ends; `typeof window` keeps the code testable with a bare window
// pyreon-lint-disable-file pyreon/no-raw-addeventlistener -- the drag end listeners live on window and are removed when the drag ends; `typeof window` keeps the code testable with a bare window
import { getCurrentScope, signal } from '@pyreon/reactivity'
import { _lastingWith } from '@pyreon/reactivity/internal'
import { matchesAccept } from './accept'
import { collectDropped, collectPasted } from './collect'
import type { FileRejection } from './types'

export interface FileDropOptions {
  /** MIME patterns and extensions; a drop of other files is refused and reported with `onReject`. */
  accept?: readonly string[]
  /** Allow several files in one drop. Default true; with `false` only the first is kept. */
  multiple?: boolean
  disabled?: boolean
  /** Deliver every dropped file to `onDrop` and use `accept` and `multiple` only to judge the drag (`isValid`), so the caller can validate with reasons. Default true: refuse here. */
  filter?: boolean
  /** Read dropped folders and flatten them (when the browser can). Default true. */
  directories?: boolean
  /** Also take files pasted onto the element (it must be focusable to receive paste). Default false. */
  paste?: boolean
  onDrop?(files: File[]): void
  onReject?(rejected: { file: File; rejection: FileRejection }[]): void
}

export interface FileDrop {
  /** True while files are dragged over the zone (also over its children: enter and leave are followed). */
  isOver(): boolean
  /** While dragging: `false` when the dragged files cannot be accepted (by type or count), `true` when they can; `null` otherwise. */
  isValid(): boolean | null
  /** Spread on the drop element. */
  dropProps: Record<string, unknown>
  dispose(): void
}

// A type guard: after it, `e.dataTransfer` is known to be there, so the handlers need no second null check.
const hasFiles = (e: DragEvent): e is DragEvent & { readonly dataTransfer: DataTransfer } => e.dataTransfer !== null && Array.from(e.dataTransfer.types ?? []).includes('Files')

function judge(data: DataTransfer, options: FileDropOptions): boolean {
  const items = Array.from(data.items ?? []).filter((i) => i.kind === 'file')

  if (options.multiple === false && items.length > 1) return false
  if (options.accept === undefined || options.accept.length === 0) return true
  // During a drag the browser tells only the MIME type, not the name: an item without a type cannot be judged, so it passes.
  return items.every((i) => i.type === '' || matchesAccept({ type: i.type }, options.accept!.filter((p) => !p.startsWith('.')).length > 0 ? options.accept!.filter((p) => !p.startsWith('.')) : ['*/*']))
}

/** Hand the files on: those that fit to `onDrop`, the others with a reason to `onReject`. */
function take(files: File[], options: FileDropOptions): void {
  if (options.filter === false) {
    if (files.length > 0) options.onDrop?.(files)

    return
  }
  const rejected: { file: File; rejection: FileRejection }[] = []
  const accepted: File[] = []

  for (const file of files) {
    if (options.accept !== undefined && !matchesAccept(file, options.accept)) rejected.push({ file, rejection: { code: 'type', message: 'Files of this type are not accepted.', params: { type: file.type, accept: options.accept, name: file.name } } })
    else if (options.multiple === false && accepted.length >= 1) rejected.push({ file, rejection: { code: 'too-many', message: 'Only one file is allowed.', params: { max: 1 } } })
    else accepted.push(file)
  }
  if (rejected.length > 0) options.onReject?.(rejected)
  if (accepted.length > 0) options.onDrop?.(accepted)
}

/**
 * State and handlers for a file drop zone. Drag enter and leave are followed, so moving over the zone's children does not make it
 * flicker; the dragged files are judged against `accept` while dragging (`isValid`); folders are read when the browser allows;
 * paste is optional. Spread `dropProps` on an element. Nothing touches the DOM until an event arrives, so it is safe to create on
 * the server.
 *
 * @example typeof useFileDrop({ accept: ['image/*'] }).dropProps.onDrop // => 'function'
 */
export function useFileDrop(options: FileDropOptions = {}): FileDrop {
  return _lastingWith(useFileDrop, options, makeFileDrop)
}

function makeFileDrop(options: FileDropOptions): FileDrop {
  const over = signal(false)
  const valid = signal<boolean | null>(null)
  // The element the pointer entered last. Not a count: when the content changes under the pointer, the element that
  // went never gets its `dragleave` to the zone, and a count would stay above zero.
  let last: EventTarget | null = null
  let listening = false

  // The browser sends the `dragleave` of an element that is off the page to that element only, so the last one is listened to itself.
  const onOwnLeave = (e: Event): void => {
    if (e.target === last) reset()
  }
  const follow = (next: EventTarget | null): void => {
    last?.removeEventListener('dragleave', onOwnLeave)
    last = next
    last?.addEventListener('dragleave', onOwnLeave)
  }
  const reset = (): void => {
    follow(null)
    over.set(false)
    valid.set(null)
    unlisten()
  }
  const onWindowEnd = (): void => reset()

  function listen(): void {
    if (listening || typeof window === 'undefined') return
    listening = true
    window.addEventListener('drop', onWindowEnd, true)
    window.addEventListener('dragend', onWindowEnd, true)
  }

  function unlisten(): void {
    if (!listening || typeof window === 'undefined') return
    listening = false
    window.removeEventListener('drop', onWindowEnd, true)
    window.removeEventListener('dragend', onWindowEnd, true)
  }

  const dropProps: Record<string, unknown> = {
    onDragEnter(e: DragEvent) {
      if (options.disabled === true || !hasFiles(e)) return
      e.preventDefault()
      const isFirst = last === null
      follow(e.target)
      if (isFirst) {
        over.set(true)
        valid.set(judge(e.dataTransfer, options))
        listen()
      }
    },
    onDragOver(e: DragEvent) {
      if (options.disabled === true || !hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = valid() === false ? 'none' : 'copy'
    },
    onDragLeave(e: DragEvent) {
      if (last === null || !hasFiles(e)) return
      // Moving to another element enters that one first, so a leave of the last one leaves the zone.
      if (e.target === last) reset()
    },
    onDrop(e: DragEvent) {
      if (options.disabled === true || !hasFiles(e)) return
      e.preventDefault()
      reset()
      collectDropped(e.dataTransfer, { directories: options.directories !== false }).then((files) => take(files, options), (error: unknown) => {
        if (process.env.NODE_ENV !== 'production') {
          // oxlint-disable-next-line no-console
          console.error('[Pyreon] useFileDrop: the dropped files could not be read', error)
        }
      })
    },
    get 'data-drag-over'() {
      return over() ? 'true' : undefined
    },
    get 'data-drop-valid'() {
      return valid() === null ? undefined : String(valid())
    },
  }
  const onPaste = (e: ClipboardEvent): void => {
    if (options.disabled === true) return
    const files = collectPasted(e.clipboardData)

    if (files.length === 0) return
    e.preventDefault()
    take(files, options)
  }

  getCurrentScope()?.add(reset)

  return {
    isOver: () => over(),
    isValid: () => valid(),
    get dropProps() {
      return options.paste === true ? Object.defineProperties({ onPaste }, Object.getOwnPropertyDescriptors(dropProps)) : dropProps
    },
    dispose: reset,
  }
}
