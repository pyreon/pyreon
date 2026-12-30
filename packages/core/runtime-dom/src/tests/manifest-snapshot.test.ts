import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import runtimeDomManifest from '../manifest'

describe('gen-docs — runtime-dom snapshot', () => {
  it('renders @pyreon/runtime-dom to its expected llms.txt bullet', () => {
    expect(renderLlmsTxtLine(runtimeDomManifest)).toMatchInlineSnapshot(`"- [@pyreon/runtime-dom](https://pyreon.dev/docs/reference/runtime-dom): DOM renderer, mount, hydrateRoot, Transition, TransitionGroup, KeepAlive, SVG/MathML namespace, custom elements. SVG and MathML elements ALWAYS use \`setAttribute()\` for prop forwarding, never property assignment. Many SVG properties (\`markerWidth\`, \`refX\`, etc.) are read-only \`SVGAnimatedLength\` getters — \`el[key] = value\` crashes. Detected by \`el.namespaceURI !== "http://www.w3.org/1999/xhtml"\`."`)
  })

  it('renders @pyreon/runtime-dom to its expected llms-full.txt section — full body snapshot', () => {
    expect(renderLlmsFullSection(runtimeDomManifest)).toMatchInlineSnapshot(`
      "## @pyreon/runtime-dom — DOM Renderer

      Surgical signal-to-DOM renderer with zero virtual DOM overhead. The compiler emits \`_tpl()\` (cloneNode-based template instantiation) + \`_bind()\` (per-node reactive bindings) calls that mount directly to the DOM without VNode diffing. Reactive text uses \`TextNode.data\` assignment (not \`.textContent\`) for minimal DOM mutation. Supports SVG/MathML namespace auto-detection (67 tags), custom elements (a property when the element has one or the value is an object, else an attribute), CSS transitions via \`<Transition>\` / \`<TransitionGroup>\`, and component caching via \`<KeepAlive>\`. Dev-mode warnings use the bundler-agnostic bare \`process.env.NODE_ENV\` production gate (auto-replaced by every modern bundler) so they tree-shake to zero bytes in production Vite builds.

      \`\`\`typescript
      import { mount, hydrateRoot, Transition, TransitionGroup, KeepAlive } from "@pyreon/runtime-dom"
      import { signal } from "@pyreon/reactivity"
      import { Show } from "@pyreon/core"

      // Mount — clears container, returns unmount function
      const unmount = mount(<App />, document.getElementById("app")!)

      // Hydrate SSR-rendered HTML (preserves existing DOM) — container FIRST
      hydrateRoot(document.getElementById("app")!, <App />)

      // Transition — CSS-based enter/leave, visibility driven by the required show accessor
      const visible = signal(true)
      const FadeExample = () => (
        <Transition name="fade" show={() => visible()}>
          <div>Content</div>
        </Transition>
      )
      // CSS: .fade-enter-active, .fade-leave-active { transition: opacity 0.3s }
      //      .fade-enter-from, .fade-leave-to { opacity: 0 }

      // TransitionGroup — drives the list itself via items / by / render (not <For> children)
      const items = signal([1, 2, 3])
      const ListExample = () => (
        <TransitionGroup
          name="list"
          items={() => items()}
          by={(i) => i}
          render={(i) => <div>{i}</div>}
        />
      )

      // KeepAlive — cache component state across mount/unmount cycles
      const tab = signal<"a" | "b">("a")
      const TabExample = () => (
        <KeepAlive>
          <Show when={tab() === "a"}><ExpensiveA /></Show>
          <Show when={tab() === "b"}><ExpensiveB /></Show>
        </KeepAlive>
      )
      \`\`\`

      > **SVG/MathML uses setAttribute only**: SVG and MathML elements ALWAYS use \`setAttribute()\` for prop forwarding, never property assignment. Many SVG properties (\`markerWidth\`, \`refX\`, etc.) are read-only \`SVGAnimatedLength\` getters — \`el[key] = value\` crashes. Detected by \`el.namespaceURI !== "http://www.w3.org/1999/xhtml"\`.
      >
      > **Custom elements: property or attribute**: On a hyphenated tag (a custom element), a prop is a JS property when the value is an object or function, or when the element has a real property of that name (on its prototype, or an own property its class made, such as a class field; Pyreon deletes only an own property it created itself); otherwise it is an attribute (removed for null/undefined/false), so an element that reads \`observedAttributes\` sees it. A text, a boolean or \`undefined\` for an attribute every element has (\`title\`, \`hidden\`, \`translate\`) is written as on every other element, unless the class defines that property itself. Hyphenated names (\`data-*\`, \`aria-*\`, \`camera-orbit\`) are always attributes, and so is \`tabindex\` (the property is \`tabIndex\`). Decided at each write, the same on the compiled and h() paths, so an element defined after mount gets its properties from the next update.
      >
      > **When a transition ends**: \`<Transition>\` and \`<TransitionGroup>\` read the running animations from the browser (\`getAnimations\`), so no duration is passed. All that the phase started, children included, are waited for; endless ones are not. With none, the phase ends in the next frame. Only a browser without \`getAnimations\` waits for the first end event, 5 seconds at most.
      >
      > **Dev warnings use bare process.env.NODE_ENV**: All dev-mode diagnostics — the \`mount()\` null-container error, invalid component-output warning, duplicate \`<For>\` keys, the text-binding coercion warnings (a VNode or raw function String()-coerced by \`_bindText\` → the "[object Object]" / function-source silent-render shapes), and the setup-throw diagnosis for a compiler-wrapped reactive prop called as a function — are gated on the bundler-agnostic bare \`process.env.NODE_ENV !== "production"\` (NOT \`typeof process\`, NOT \`import.meta.env.DEV\`). Every modern bundler literal-replaces it at consumer build time; production bundles contain zero warning bytes.
      >
      > **Event delegation**: \`setupDelegation(container)\` is called by \`mount()\` — common events are delegated to the container root for performance. Direct event binding (non-delegated) is used for events that do not bubble (focus, blur, scroll, etc.).
      "
    `)
  })

  it('renders @pyreon/runtime-dom to MCP api-reference entries — one per api[] item', () => {
    const record = renderApiReferenceEntries(runtimeDomManifest)
    // +1: __PYREON_DEVTOOLS__ (reactive-devtools hook surface); +1: onHydrationMismatch;
    // +2: trackInputLimits, trackSelectOptions. +1: _tplNs. +1: trackVisitorChanges.
    expect(Object.keys(record).length).toBe(14)
    expect(Object.keys(record)).toContain('runtime-dom/mount')
    expect(record['runtime-dom/onHydrationMismatch']?.notes).toContain('production')
    // Spot-check the flagship API — mount is the primary entry point
    const mount = record['runtime-dom/mount']!
    expect(mount.notes).toContain('container')
    expect(mount.mistakes?.split('\n').length).toBeGreaterThan(2)
  })
})
