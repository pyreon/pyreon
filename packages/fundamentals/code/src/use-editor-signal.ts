import { onUnmount } from '@pyreon/core'
import { _lastingWith } from '@pyreon/reactivity/internal'
import { bindEditorToSignal } from './bind-signal'
import type { BindEditorToSignalOptions } from './bind-signal'

/**
 * Reactive hook for binding an editor instance to a signal with automatic
 * cleanup. Wraps `bindEditorToSignal` and calls `dispose()` on unmount,
 * eliminating the need for manual cleanup.
 *
 * @example
 * ```tsx
 * import { createEditor, useEditorSignal } from '@pyreon/code'
 * import { signal } from '@pyreon/reactivity'
 *
 * function MyEditor() {
 *   const code = signal('console.log("hello")')
 *   const editor = createEditor({
 *     value: code(),
 *     language: 'javascript',
 *   })
 *
 *   // Auto-cleanup on unmount — no need to call dispose manually
 *   useEditorSignal({
 *     editor,
 *     signal: code,
 *     serialize: (val) => val,
 *     parse: (text) => text,
 *   })
 *
 *   return <CodeEditor instance={editor} />
 * }
 * ```
 */
export function useEditorSignal<T>(
  options: BindEditorToSignalOptions<T>,
): void {
  // A binding that is made again writes the signal over a text that `parse` does not take yet.
  _lastingWith([useEditorSignal, options.editor, options.signal], options, bindForComponent)
}

function bindForComponent<T>(options: BindEditorToSignalOptions<T>): void {
  const binding = bindEditorToSignal({ ...options, onParseError: (error) => options.onParseError?.(error) })

  onUnmount(() => binding.dispose())
}
