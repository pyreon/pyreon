import { onUnmount } from '@pyreon/core'
import { registerHotkey } from '@pyreon/hotkeys'
import { signal } from '@pyreon/reactivity'

/**
 * Press one of the shortcuts: it appears in the list. `mod` is Command on a Mac and Ctrl elsewhere,
 * and `g t` means g and then t. Each `registerHotkey` returns the function that removes it.
 */
export default function HotkeysKeypressRecorder() {
  const log = signal<string[]>([])
  const add = (label: string) => log.update((l) => [label, ...l].slice(0, 6))

  const disposers = [
    registerHotkey('mod+k', () => add('mod+k → command palette'), {
      description: 'Command palette',
    }),
    registerHotkey('?', () => add('? → help'), { description: 'Show help' }),
    registerHotkey('g t', () => add('g t → go to top'), { description: 'Go to top' }),
    registerHotkey('mod+shift+p', () => add('mod+shift+p → preferences'), {
      description: 'Preferences',
    }),
  ]
  onUnmount(() => {
    for (const dispose of disposers) dispose()
  })

  return (
    <div class="col">
      <div class="card" style={{ textAlign: 'center' }}>
        <div class="muted">Try a shortcut</div>
        <div style={{ fontSize: '15px', fontWeight: '700', marginTop: '6px' }}>
          ⌘K &nbsp;·&nbsp; ? &nbsp;·&nbsp; g&nbsp;t &nbsp;·&nbsp; ⌘⇧P
        </div>
      </div>
      <div
        class="card"
        style={{ fontFamily: 'JetBrains Mono, ui-monospace, monospace', fontSize: '13px' }}
      >
        {() =>
          log().length === 0 ? (
            <span class="muted">no shortcut fired yet</span>
          ) : (
            <div class="col" style={{ gap: '4px' }}>
              {log().map((entry) => (
                <div>↳ {entry}</div>
              ))}
            </div>
          )
        }
      </div>
    </div>
  )
}
