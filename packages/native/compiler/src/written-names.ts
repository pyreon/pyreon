/**
 * The compiler reads an export of the framework under its own name (`canonical-names.ts`), and so do its messages. The
 * author hears the name in the file: `<Box>` where `Stack` is imported as `Box`.
 */
import type { Meaning } from './binding'

/** The names of the compiler that the file writes in another way. */
export class WrittenNames {
  /** A name of the compiler → each name in the file that stands for it, with what that one is. */
  private readonly names = new Map<string, Map<string, string>>()

  /** The compiler says `name`, which stands for `meaning`, and the file has `written`. */
  add(name: string, written: string, meaning: Meaning): void {
    const inFile = this.names.get(name) ?? new Map<string, string>()
    this.names.set(name, inFile.set(written, meaning.kind === 'package' ? `\`${name}\` of ${meaning.module}` : `\`${name}\``))
  }

  /** The file also has each of these under its own name: the same export, or something of the app. */
  addThemselves(names: ReadonlySet<string>): void {
    for (const [name, inFile] of this.names) if (names.has(name)) inFile.set(name, '')
  }

  /** `message` with the names in the file. Where the file has two for one, the message says so instead. */
  inMessage(message: string): string {
    let text = message
    const notes: string[] = []
    for (const [name, inFile] of this.names) {
      const place = placeInMessage(name)
      if (!place.test(message)) continue
      if (inFile.size === 1) text = text.replace(new RegExp(place, 'g'), () => [...inFile.keys()][0]!)
      else for (const [written, what] of inFile) if (written !== name) notes.push(`\`${written}\` is ${what}`)
    }

    return notes.length === 0 ? text : `${text} In this file ${notes.join(', ')}.`
  }
}

/**
 * Where a message means the export `name`: `<Stack …>`, `signal(…)`, `` `signal` ``, and `onMount` wherever it stands.
 * `Text(…)` is Swift, "a signal" is a word, `'signal'` is quoted from another compiler, and beside its package
 * (`import { signal } from …`, `signal() (from @pyreon/…)`) an export has the name that the package gives it.
 */
function placeInMessage(name: string): RegExp {
  const escaped = name.replaceAll('$', '\\$')
  if (/^[A-Z]/.test(name)) return new RegExp(`(?<=</?)${escaped}(?![\\w$])`)
  const word = `(?<![\\w$./@'-])${escaped}(?![\\w$'])(?!(?:\\(\\))? \\(from )(?![^\`{]*\\} from)`

  return new RegExp(/[a-z][A-Z]|_$/.test(name) ? word : `(?<=\`)${word}(?=\`)|${word}(?=[(<])`)
}
