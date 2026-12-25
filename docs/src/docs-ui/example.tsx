import { Example, registerExamples } from '@pyreon/zero-content'
import { ExampleCode } from './example-code'
import { When } from './when'

/**
 * `<Example file="./examples/…" />` in the docs (an island, `ExampleIsland`):
 * zero-content's `<Example>`, which mounts the real example file near the
 * viewport, and a button that shows the code of that file. The registry is
 * filled here, in the island's own chunk, so a page without examples loads
 * none of it; each example stays its own lazy chunk, and the codes load on the
 * first click (`example-codes.ts`). Keys are written relative to `src/`
 * (`./examples/…`), the form the Markdown uses.
 */
const examples = Object.fromEntries(
  Object.entries(import.meta.glob('../examples/**/*.tsx')).map(([key, load]) => [key.replace(/^\.\.\//, './'), load]),
)
registerExamples(examples)

/** The props the Markdown passes (`ExampleProps`, as a JSON-able type for the island). */
type DocsExampleProps = { file: string; share?: string; shareInitial?: string | number | boolean; class?: string; title?: string }

export default function DocsExample(props: DocsExampleProps) {
  const path = props.file.replace(/(\.tsx)?$/, '.tsx')

  return (
    <div class="dx-example">
      <Example {...props} />
      <When on={examples[path]}>
        <ExampleCode
          name={path.split('/').pop() ?? path}
          load={() => import('./example-codes').then((m) => m.loadExampleCode(path))}
        />
      </When>
    </div>
  )
}
