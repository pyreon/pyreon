import { CodeEditor, createEditor } from '@pyreon/code'
import { onUnmount } from '@pyreon/core'

const source = `function greet(name: string) {
  return \`Hello, \${name}!\`
}
`

/**
 * Type in the editor and move the cursor: the line below reads the editor's own signals.
 * The button writes one of them, `theme`, and the editor follows.
 */
export default function ReactiveCodeEditor() {
  const editor = createEditor({
    value: source,
    language: 'typescript',
    theme: 'dark',
    ariaLabel: 'TypeScript code',
  })
  onUnmount(() => editor.dispose())

  const isDark = () => editor.theme() === 'dark'

  return (
    <div class="col">
      <div class="row">
        <button onClick={() => editor.theme.set(isDark() ? 'light' : 'dark')}>
          {isDark() ? 'Use the light theme' : 'Use the dark theme'}
        </button>
        <button onClick={() => editor.value.set(source)}>Reset the code</button>
      </div>
      <CodeEditor
        instance={editor}
        style="height: 200px; border: 1px solid var(--border); border-radius: 6px;"
      />
      <div class="muted">
        {editor.lineCount()} lines, cursor in line {editor.cursor().line}, column{' '}
        {editor.cursor().col}
      </div>
    </div>
  )
}
