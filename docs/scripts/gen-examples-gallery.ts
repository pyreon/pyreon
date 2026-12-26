#!/usr/bin/env bun
/**
 * Generates the Examples page: a table of the example apps, then every file of
 * `docs/src/examples/` as a live example, grouped by topic. An example's title
 * and the link to its page come from the docs page that uses it
 * (`<Example file="…" title="…" />`), so they are written once.
 * Run: `bun docs/scripts/gen-examples-gallery.ts` from the repo root.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { escFlow, yaml } from './_md-safe'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const EX_DIR = join(REPO_ROOT, 'docs', 'src', 'examples')
const PAGES = join(REPO_ROOT, 'docs', 'src', 'content', 'docs')
const OUT = join(PAGES, 'examples.md')
const GITHUB = 'https://github.com/pyreon/pyreon/tree/main/examples'

const titleCase = (s: string) =>
  s
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bApi\b/g, 'API')
    .replace(/\bSsr\b/g, 'SSR')
    .replace(/\bUi\b/g, 'UI')
    .replace(/\bDom\b/g, 'DOM')

const TOPIC_TITLE: Record<string, string> = {
  a11y: 'Accessibility',
  'runtime-dom': 'Runtime DOM',
  'ui-core': 'UI Core',
  'state-tree': 'State Tree',
  'url-state': 'URL State',
  dnd: 'Drag & Drop',
  http: 'HTTP',
  i18n: 'Translations',
  rx: 'Rx',
  tutorial: 'Build a todo app',
}

/** Titles of the examples that stand on their page without one. */
const EXAMPLE_TITLE: Record<string, string> = {
  'bridge-counter-button': 'One signal in two examples: the button',
  'bridge-counter-readout': 'One signal in two examples: the number',
  'tutorial/todo-1-list': 'Step 1: a list',
  'tutorial/todo-2-add': 'Step 2: add a todo',
  'tutorial/todo-3-toggle': 'Step 3: mark it as done',
  'tutorial/todo-4-counts': 'Step 4: count what is left',
  'tutorial/todo-5-filter': 'Step 5: filter the list',
  'tutorial/todo-app': 'The finished app',
}

const APPS: [name: string, dir: string, shows: string][] = [
  ['Kanban board', 'kanban', 'Data inside data with State Tree, drag and drop, saved in the browser'],
  ['Hacker News reader', 'hn-clone', 'Many pages, live data from a public API, bookmarks, search'],
  ['Shared board', 'collab-board', 'Two people change one board at the same time'],
  ['Islands', 'islands-showcase', 'Six islands on one page, each one starts at a different moment'],
  ['App showcase', 'app-showcase', 'One app with about 30 packages: blog, shop, chat, diagrams and more'],
  ['Bookshelf', 'lathe-bookshelf', 'An app generated from an OpenAPI file'],
  ['Component workshop', 'atlas-workshop', 'A component library in the Atlas workbench'],
  ['Today', 'native-showcase', 'One source for web, iOS and Android (experimental)'],
  ['React, Preact, Vue, Solid, Svelte', 'compat', 'Small apps written with the API of another framework'],
]

// Where the docs use an example, and under which title.
const used = new Map<string, { page: string; title?: string }>()

for (const file of (readdirSync(PAGES, { recursive: true }) as string[]).filter((f) => f.endsWith('.md') && f !== 'examples.md').sort()) {
  for (const [, path, rest] of readFileSync(join(PAGES, file), 'utf8').matchAll(/^<Example file="\.\/examples\/([^"]+?)(?:\.tsx)?"(.*)\/>$/gm)) {
    const title = /title="([^"]*)"/.exec(rest!)?.[1]?.replace(/ — live$/i, '')
    const known = used.get(path!)
    // The first page that gives it a title is its page.
    if (!known || (!known.title && title)) used.set(path!, { page: file.replace(/\.md$/, ''), ...(title ? { title } : {}) })
  }
}

const pageTitle = (page: string): string =>
  /^title: *(["']?)(.*?)\1$/m.exec(readFileSync(join(PAGES, `${page}.md`), 'utf8'))?.[2] ?? page

// Collect topic → example slugs.
const topics: { topic: string; title: string; examples: string[] }[] = []

const sharedExamples = readdirSync(EX_DIR)
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => f.replace(/\.tsx$/, ''))
  .sort()

if (sharedExamples.length)
  topics.push({ topic: '', title: 'Shared state and effects', examples: sharedExamples })

for (const topic of readdirSync(EX_DIR).sort()) {
  const dir = join(EX_DIR, topic)
  if (!statSync(dir).isDirectory()) continue
  const examples = readdirSync(dir)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => f.replace(/\.tsx$/, ''))
    .sort()
  if (examples.length)
    topics.push({ topic, title: TOPIC_TITLE[topic] ?? titleCase(topic), examples })
}

const total = topics.reduce((n, t) => n + t.examples.length, 0)

const out: string[] = [
  '---',
  `title: ${yaml('Examples')}`,
  `description: ${yaml(`${total} live examples you can use on this page, each with its code, and whole example apps to read.`)}`,
  '---',
  '',
  `${total} small examples run right on this page. Try them, then press **Show code** to see the whole file.`,
  '',
  '## Example apps',
  '',
  'These are whole apps in the Pyreon repository. They run there together with the source of the packages, so read them for ideas and [start your own project](/docs/quickstart) with the scaffolder.',
  '',
  '| App | What you can see in it |',
  '| --- | --- |',
  ...APPS.map(([name, dir, shows]) => `| [${name}](${GITHUB}/${dir}) | ${shows} |`),
  '',
]

for (const t of topics) {
  const paths = t.examples.map((ex) => (t.topic ? `${t.topic}/${ex}` : ex))
  const pages = [...new Set(paths.flatMap((path) => used.get(path)?.page ?? []))].sort()
  out.push(`## ${t.title}`, '')
  if (pages.length > 0) out.push(`Explained in ${pages.map((page) => `[${escFlow(pageTitle(page))}](/docs/${page})`).join(', ')}.`, '')
  for (const path of paths) {
    const title = used.get(path)?.title ?? EXAMPLE_TITLE[path]
    if (!title) throw new Error(`[Pyreon] The example ${path} has no title. Give its <Example> on a docs page a title, or add it to EXAMPLE_TITLE in gen-examples-gallery.ts.`)
    out.push(`### ${escFlow(title)}`, '', `<Example file="./examples/${path}" />`, '')
  }
}

writeFileSync(
  OUT,
  out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd() + '\n',
)

console.warn(
  `[gen-examples-gallery] ${total} examples across ${topics.length} topics → docs/src/content/docs/examples.md`,
)
