import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import manifest from '../manifest'

describe('gen-docs — toast snapshot', () => {
  it('renders to llms.txt bullet', () => {
    expect(renderLlmsTxtLine(manifest)).toMatchInlineSnapshot(`"- [@pyreon/toast](https://pyreon.dev/docs/reference/toast): Toast notifications — toast(), toast.success/error/warning/info/loading, Toaster component, a11y (peer: @pyreon/runtime-dom). Unlike most Pyreon packages, toast uses a module-level signal store — \`toast()\` works from event handlers, effects, or any non-component code. The \`<Toaster />\` component reads from this shared store."`)
  })

  it('renders to llms-full.txt section', () => {
    expect(renderLlmsFullSection(manifest)).toMatchInlineSnapshot(`
      "## @pyreon/toast — Toast Notifications

      Imperative toast notifications for Pyreon. Call \`toast()\` from anywhere in your app — no provider or context needed. Preset variants (\`toast.success\`, \`toast.error\`, etc.), a \`toast.promise()\` helper for async operations, and \`toast.update()\` for loading-to-success patterns. Render \`<Toaster />\` once at the app root — it uses Portal, animated enter/leave CSS transitions, auto-dismiss, and a countdown that suspends on hover, on keyboard focus, and while the tab is hidden. Accessible with a type-aware live-region role — \`role="alert"\` (assertive) for error/warning, \`role="status"\` (polite) for info/success — plus \`aria-atomic\`.

      \`\`\`typescript
      import { toast, Toaster } from '@pyreon/toast'

      // Mount Toaster once at app root:
      function App() {
        return (
          <>
            <Toaster position="top-right" duration={4000} />
            <MainContent />
          </>
        )
      }

      // Call toast() from anywhere — no provider needed:
      toast('Hello!')

      // Preset variants:
      toast.success('Saved successfully!')
      toast.error('Something went wrong')
      toast.warning('Session expiring soon')
      toast.info('New version available')

      // Loading → success pattern:
      const id = toast.loading('Saving...')
      try {
        await saveData()
        toast.update(id, { type: 'success', message: 'Done!' })
      } catch {
        toast.update(id, { type: 'error', message: 'Save failed' })
      }

      // Promise helper — auto-transitions through states:
      toast.promise(fetchData(), {
        loading: 'Loading...',
        success: 'Loaded!',
        error: 'Failed to load',
      })

      // Dismiss (soft — animates out) or remove (hard — instant):
      const toastId = toast('Dismissable')
      toast.dismiss(toastId)  // soft-dismiss one (plays the leave animation)
      toast.dismiss()         // soft-dismiss all
      toast.remove(toastId)   // hard-remove one (no animation)
      toast.remove()          // hard-remove all
      \`\`\`

      > **Peer dep**: @pyreon/runtime-dom
      >
      > **No provider needed**: Unlike most Pyreon packages, toast uses a module-level signal store — \`toast()\` works from event handlers, effects, or any non-component code. The \`<Toaster />\` component reads from this shared store.
      >
      > **Peer dep**: \`@pyreon/runtime-dom\` is required because \`<Toaster />\` JSX emits \`_tpl()\` calls — declare it in consumer app dependencies.
      >
      > **Colours**: \`--pyreon-toast-bg\`, \`-fg\`, \`-muted\`, \`-border\`, \`-accent\` and \`-radius\` style a toast; one that is not set follows the variable every package shares (\`--pyreon-bg\`, \`--pyreon-fg\`, \`--pyreon-muted\`, \`--pyreon-border\`, \`--pyreon-accent\`, \`--pyreon-radius\`), then the default.
      >
      > **Content Security Policy**: \`<Toaster />\` injects its stylesheet once as \`<style data-pyreon-toast>\`, which a policy without \`'unsafe-inline'\` in \`style-src\` refuses (a console error on every page, and no base layout). Pass \`nonce\` to have the element carry the request's nonce, or set \`injectStyles={false}\` and \`import '@pyreon/toast/styles.css'\` — the same rules as a file, which \`style-src 'self'\` allows. Inline \`style\` props are applied through CSSOM and are not affected.
      >
      > **When the countdown is suspended**: The auto-dismiss timer suspends while the pointer is over the stack, while keyboard focus is inside it, and while the tab is hidden — a four-second toast is four seconds of ATTENTION, not of wall clock, so one raised just before the user switches tabs is still there when they come back. The three are INDEPENDENT holds: releasing one (a \`mouseleave\`) does not restart the clock while another (focus still inside) is outstanding. Built into \`<Toaster />\` with no configuration needed.
      >
      > **Sign-out**: \`resetScope('user')\` (from \`@pyreon/reactivity\`) removes every toast with its timer and does not call \`onDismiss\`. Raise the toast about the sign-out itself after it.
      "
    `)
  })

  it('renders to MCP api-reference entries', () => {
    const record = renderApiReferenceEntries(manifest)
    expect(Object.keys(record).length).toBe(2)
    expect(record['toast/toast']!.notes).toContain('imperative')
    expect(record['toast/toast']!.mistakes?.split('\n').length).toBe(9)
  })
})
