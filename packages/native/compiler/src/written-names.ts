/**
 * The compiler reads an export of the framework under its own name (`canonical-names.ts`), and so do its messages. The
 * author hears the name in the file: `<Box>` where `Stack` is imported as `Box`.
 */
import { bindingOf, type Meaning } from './binding'
import type { JsxElementIR } from './types'
import { escapeRegExp } from './verbatim-call-warning'

/** The names of the compiler that the file writes in another way. */
export class WrittenNames {
  /** A name of the compiler → each name in the file that stands for it, with what that one is. */
  private readonly names = new Map<string, Map<string, string>>()
  /** The names of the compiler that the file has too. */
  private readonly inFile = new Set<string>()

  /** The compiler says `name`, which stands for `meaning`, and the file has `written`. */
  add(name: string, written: string, meaning: Meaning): void {
    // Plain Mode's own import (`signal as __plainSignal`): the author wrote `state(…)`.
    if (written.startsWith('__plain')) return
    const inFile = this.names.get(name) ?? new Map<string, string>()
    this.names.set(name, inFile.set(written, meaning.kind === 'package' ? `\`${name}\` of ${meaning.module}` : `\`${name}\``))
  }

  /** The file has each of `names` itself: a message can say it. */
  leave(names: Iterable<string>): void {
    for (const name of names) this.inFile.add(name)
  }

  /** What `name` can be called in the file: each name that stands for it, and itself where the file has it too. */
  of(name: string): string[] {
    const others = [...(this.names.get(name)?.keys() ?? [])]

    return others.length === 0 || this.inFile.has(name) ? [name, ...others] : others
  }

  /** `message` with the names in the file. Where the file has two for one, the message says so instead. */
  inMessage(message: string): string {
    let text = message
    const notes: string[] = []
    for (const [name, inFile] of this.names) {
      const place = placeInMessage(name)
      if (this.inFile.has(name) || !place.test(message)) continue
      if (inFile.size === 1) text = text.replace(new RegExp(place, 'g'), () => [...inFile.keys()][0]!)
      else for (const [written, what] of inFile) notes.push(`\`${written}\` is ${what}`)
    }

    return notes.length === 0 ? text : `${text} In this file ${notes.join(', ')}.`
  }
}

const elementInMessage = (tag: string, flags?: string): RegExp => new RegExp(`(?<=</?)${escapeRegExp(tag)}(?![\\w$])`, flags)

/** An element while it is emitted: the name the author gave it, and the tags that the compiler has for it. */
interface Emitted {
  readonly written: string
  readonly tags: Set<string>
}

/**
 * The names in the messages of an emitter. What it says while it emits an element is about the innermost one, and has the
 * name in the file: `<Grid>` also where a plugin makes it a `Stack`. The messages stay as they are until the end, because
 * the emitter compares them.
 */
export class ElementNames {
  private current: Emitted | undefined
  /** By message, what it is about. */
  private readonly about: (Emitted | undefined)[] = []

  reset(): void {
    this.current = undefined
    this.about.length = 0
  }

  /** Emit `e`. What `run` adds to `messages` is about it, except what the elements inside it add. */
  element<T>(e: JsxElementIR, messages: readonly string[], run: () => T): T {
    const outer = this.current
    this.keep(messages)
    this.current = { written: bindingOf(e)?.written ?? e.tag, tags: new Set([e.tag]) }
    try {
      return run()
    } finally {
      this.keep(messages)
      this.current = outer
    }
  }

  /** The element that is emitted is a `tag` now. */
  becomes(tag: string): void {
    this.current?.tags.add(tag)
  }

  /** All `messages` with their names. */
  inMessages(messages: readonly string[]): string[] {
    return messages.map((message, i) => {
      const { written, tags } = this.about[i] ?? { written: '', tags: [] }
      let text = message
      for (const tag of tags) text = text.replace(elementInMessage(tag, 'g'), () => written)

      return text
    })
  }

  private keep(messages: readonly string[]): void {
    this.about.length = Math.min(this.about.length, messages.length)
    while (this.about.length < messages.length) this.about.push(this.current)
  }
}

/**
 * Where a message means the export `name`: `<Stack …>`, `signal(…)`, `` `signal` ``, `` `toast.error(…)` ``, and `onMount`
 * wherever it stands.
 * `Text(…)` is Swift, "a signal" is a word, `'signal'` is quoted from another compiler, and beside its package
 * (`import { signal } from …`, `signal() (from @pyreon/…)`) an export has the name that the package gives it.
 */
function placeInMessage(name: string): RegExp {
  if (/^[A-Z]/.test(name)) return elementInMessage(name)
  const word = `(?<![\\w$./@'-])${escapeRegExp(name)}(?![\\w$'])(?!(?:\\(\\))? \\(from )(?![^\`{]*\\} from)`

  return new RegExp(/[a-z][A-Z]|_$/.test(name) ? word : `(?<=\`)${word}(?=[\`.[])|${word}(?=[(<])`)
}
