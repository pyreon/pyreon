// One rule says which objects are VNodes, and it lives in one place.
//
// A VNode is an object that carries the mark `h()` gives it (`packages/core/core/src/vnode-mark.ts`). Everything else is
// data, and a renderer shows data as text whatever its keys are called. That only holds while every package asks the
// shared tests (`_isVNode`, `_isNativeItem`, `_isVNodeLike` from `@pyreon/core/internal`): a package that decides by
// SHAPE (`'type' in v && 'props' in v`) disagrees with the renderers, and with the next copy of the test.
//
// So this gate fails on a new copy in shipped source:
//   - an object tested for both `type` and `props` (with `in`, or with `typeof v.type` and `typeof v.props`);
//   - a `'type' in …` test on a value cast to `VNode`;
//   - the mark (`$$pyreon`) read or written outside the files that own it;
//   - `__isNative`, the flag the mark replaced.
//
// Static and line-based, with comments removed: it runs in `validate-fast` in milliseconds.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const REPO = join(import.meta.dirname, '..')

/** Files that own the mark: core defines and writes it, runtime-dom writes it on templates and reads it once per mount. */
const MARK_OWNERS = new Set([
  'packages/core/core/src/vnode-mark.ts',
  'packages/core/core/src/types.ts',
  'packages/core/core/src/h.ts',
  'packages/core/runtime-dom/src/mount.ts',
  'packages/core/runtime-dom/src/template.ts',
  // Below core: a merge never goes into a VNode.
  'packages/core/reactivity/src/mergeable.ts',
])

/** Shape tests that do not decide whether something is a VNode. Each needs a reason. */
const SHAPE_EXEMPT: Readonly<Record<string, string>> = {
  'packages/core/core/src/child-text.ts': 'the dev warning for a hand-built VNode: the object is text either way',
  'packages/fundamentals/document/src/nodes.ts': 'a DocNode is plain data with the same keys; `_isVNode` rules VNodes out',
}

export interface Finding {
  readonly file: string
  readonly line: number
  readonly text: string
}

const TYPE_IN = /['"]type['"]\s+in\b/
const PROPS_IN = /['"]props['"]\s+in\b/
const TYPEOF_TYPE = /\btypeof\s+\(?\w+(?:\s+as\b[^)]*\))?\??\.type\b/
const TYPEOF_PROPS = /\btypeof\s+\(?\w+(?:\s+as\b[^)]*\))?\??\.props\b/
const AS_VNODE = /\bas\s+VNode\b/
/** The mark as code: read, tested with `in`, or written as a key. A message may name it. */
const MARK = /\.\$\$pyreon\b|['"]\$\$pyreon['"]|\$\$pyreon\??\s*:/
const OLD_FLAG = /\.__isNative\b|\b__isNative\??:/

/** How far apart the two halves of one test may be written. */
const WINDOW = 6

/** Blank out comments, keeping every line where it is. */
function withoutComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, '$1')
}

/** Copies of the shape test in one file's text. Pure: unit-tested. */
export function findShapeTests(file: string, text: string): Finding[] {
  const raw = text.split('\n')
  const lines = withoutComments(text).split('\n')
  const out: Finding[] = []
  const near = (i: number, re: RegExp): boolean =>
    lines.slice(Math.max(0, i - WINDOW), i + WINDOW + 1).some((l) => re.test(l))
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const shape =
      !(file in SHAPE_EXEMPT) &&
      ((TYPE_IN.test(line) && (near(i, PROPS_IN) || AS_VNODE.test(line))) ||
        (TYPEOF_TYPE.test(line) && near(i, TYPEOF_PROPS)))
    if (shape || OLD_FLAG.test(line) || (MARK.test(line) && !MARK_OWNERS.has(file))) {
      out.push({ file, line: i + 1, text: raw[i]!.trim() })
    }
  }

  return out
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'tests' || name === '__tests__' || name === 'lib') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (/\.tsx?$/.test(name) && !/\.(?:test|spec|d)\.tsx?$/.test(name)) out.push(path)
  }
}

/** Every non-test source file of every package. */
export function scannedFiles(repo = REPO): string[] {
  const out: string[] = []
  const packages = join(repo, 'packages')
  for (const category of readdirSync(packages)) {
    if (!statSync(join(packages, category)).isDirectory()) continue
    for (const pkg of readdirSync(join(packages, category))) {
      const src = join(packages, category, pkg, 'src')
      if (statSync(src, { throwIfNoEntry: false })?.isDirectory()) walk(src, out)
    }
  }

  return out.map((f) => relative(repo, f).split(sep).join('/')).sort()
}

/** Exemptions whose file is gone or no longer holds a shape test: they must not outlive their reason. */
export function staleExemptions(read: (file: string) => string | null): string[] {
  return Object.keys(SHAPE_EXEMPT).filter((file) => {
    const text = read(file)

    return text === null || !TYPE_IN.test(withoutComments(text))
  })
}

function main(): void {
  const files = scannedFiles()
  if (files.length === 0) {
    console.error('[check-vnode-shape-tests] scanned NO files: the scan is broken, not clean')
    process.exit(1)
  }
  const read = (file: string): string | null => {
    try {
      return readFileSync(join(REPO, file), 'utf8')
    } catch {
      return null
    }
  }
  const findings = files.flatMap((f) => findShapeTests(f, read(f)!))
  const stale = staleExemptions(read)
  if (findings.length === 0 && stale.length === 0) {
    console.log(`[check-vnode-shape-tests] OK: ${files.length} files, every VNode test is the shared one`)

    return
  }
  if (findings.length > 0) {
    console.error('[check-vnode-shape-tests] these decide by shape whether an object is a VNode:')
    for (const f of findings) console.error(`  ${f.file}:${f.line}  ${f.text}`)
    console.error(
      'Fix: a plain object is data whatever its keys are. Call `_isVNode`, `_isNativeItem` or `_isVNodeLike` from ' +
        '`@pyreon/core/internal`. If the test is not about VNodes, add the file to SHAPE_EXEMPT with the reason.',
    )
  }
  for (const file of stale) {
    console.error(`[check-vnode-shape-tests] SHAPE_EXEMPT lists ${file}, which holds no shape test. Remove the entry.`)
  }
  process.exit(1)
}

if (import.meta.main) main()
