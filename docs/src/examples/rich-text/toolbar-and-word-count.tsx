import { onUnmount } from '@pyreon/core'
import { createRichTextEditor, RichText } from '@pyreon/rich-text'

function FormatButton(props: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      aria-pressed={props.active}
      onClick={() => props.onClick()}
      style={{ borderColor: props.active ? 'var(--accent)' : 'var(--border)' }}
    >
      {props.label}
    </button>
  )
}

/**
 * Put the cursor into the bold word: the Bold button lights up, because `isActive` is live.
 * Type something and watch the number of words.
 */
export default function ToolbarAndWordCount() {
  const editor = createRichTextEditor({
    content: '<p>Try <strong>bold</strong>, <em>italic</em>, and a list.</p>',
    ariaLabel: 'Example text',
  })
  onUnmount(() => editor.dispose())

  const bold = () => editor.chain()?.toggleBold().run()
  const italic = () => editor.chain()?.toggleItalic().run()
  const list = () => editor.chain()?.toggleBulletList().run()

  return (
    <div class="col">
      <div class="row">
        <FormatButton label="Bold" active={editor.isActive('bold')} onClick={bold} />
        <FormatButton label="Italic" active={editor.isActive('italic')} onClick={italic} />
        <FormatButton label="List" active={editor.isActive('bulletList')} onClick={list} />
        <button disabled={!editor.canUndo()} onClick={() => editor.undo()}>
          Undo
        </button>
        <button disabled={!editor.canRedo()} onClick={() => editor.redo()}>
          Redo
        </button>
      </div>
      <RichText instance={editor} class="card" style="min-height: 8rem;" />
      <div class="muted">
        {editor.wordCount()} words, {editor.characterCount()} characters
      </div>
    </div>
  )
}
