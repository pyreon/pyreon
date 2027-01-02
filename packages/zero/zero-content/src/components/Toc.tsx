import { computed, effect, isServer, onCleanup, signal } from '@pyreon/reactivity'
import { _writeHistory } from '@pyreon/reactivity/internal'
import { cx, nativeCompat, onMount } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import type { Heading } from '../types'

// ─── <Toc> — page table-of-contents with scroll-spy ───────────────────────
//
// Renders a flat list of level-2/3 headings + tracks which is currently
// in view via `IntersectionObserver`. The active heading flips its
// `aria-current` and applies a `.pyreon-toc__link--active` class.
//
// SSR-safe: when `IntersectionObserver` is undefined (no window) the
// component still emits the heading list — just without scroll-spy
// state. The reactive active-id signal lives client-side only.

export interface TocProps {
  /** Headings exported by the compiled markdown module. */
  headings: Heading[]
  /** Container element class — useful when the host wants the TOC
   *  styled differently in different layout contexts. */
  class?: string
  /** Min level to include. Default 2. */
  minLevel?: number
  /** Max level to include. Default 3. */
  maxLevel?: number
  /** Reactive accessor; defaults to listening to the IntersectionObserver
   *  internally. Pass a custom accessor to drive scroll-spy externally. */
  activeSlug?: () => string | null
  /** PR-I audit H13 — when true, clicking a TOC link smooth-scrolls to
   *  the section AND updates the URL hash without a full page jump.
   *  Falls back to the browser's native jump when `scrollIntoView`
   *  isn't supported (older runtimes, SSR). Default `true`. */
  smoothScroll?: boolean
  /** PR-I audit H13 — extra pixel offset applied when smooth-scrolling
   *  to a heading. Useful for sites with a sticky header that would
   *  otherwise cover the scrolled-to heading. Default `0`. */
  scrollOffset?: number
}

/**
 * Filter headings by level range. Pure — exported for testing.
 *
 * @internal exported for testing
 */
export function filterHeadings(
  headings: Heading[],
  minLevel: number,
  maxLevel: number,
): Heading[] {
  return headings.filter((h) => h.level >= minLevel && h.level <= maxLevel)
}

export const Toc = /* @__PURE__ */ nativeCompat(function Toc(props: TocProps): VNodeChild {
  const filtered = computed(() =>
    filterHeadings(props.headings, props.minLevel ?? 2, props.maxLevel ?? 3),
  )

  // PR-I audit H13 — smooth-scroll on click handler. The native
  // `<a href="#slug">` click already jumps via `:target`; intercepting
  // it gives us animated scroll + sticky-header offset. Falls through
  // to the browser default when smoothScroll is off.
  const handleClick = (slug: string) => (e: Event) => {
    if (props.smoothScroll === false) return
    if (isServer) return
    const el = document.getElementById(slug)
    if (el === null) return
    e.preventDefault()
    const rect = el.getBoundingClientRect()
    const target = (window.pageYOffset || 0) + rect.top - (props.scrollOffset ?? 0)
    window.scrollTo({ top: target, behavior: 'smooth' })
    // Update history hash WITHOUT triggering the browser's native jump. Keep
    // the entry's state: it belongs to whoever created the entry (the
    // router's `__pyreonIdx` stamp), and `null` would erase it (#4388).
    _writeHistory('replaceState', history.state, `#${slug}`)
  }

  // Internal scroll-spy state. Used only when no external `activeSlug`
  // accessor is supplied.
  const internalActive = signal<string | null>(null)

  const activeSlug = (): string | null => (props.activeSlug ?? internalActive)()

  onMount(() => {
    if (isServer || typeof IntersectionObserver === 'undefined') return undefined

    const spy = effect(() => {
      const slugs = filtered().map((h) => h.slug)
      if (props.activeSlug || slugs.length === 0) return

      const observer = new IntersectionObserver(
        (entries) => {
          // Pick the topmost intersecting heading.
          const visible = entries.filter((e) => e.isIntersecting)
          if (visible.length === 0) return
          visible.sort(
            (a, b) =>
              a.target.getBoundingClientRect().top -
              b.target.getBoundingClientRect().top,
          )
          const id = visible[0]!.target.id
          if (id) internalActive.set(id)
        },
        { rootMargin: '0px 0px -60% 0px', threshold: 0 },
      )
      // In the next frame: with the headings of another page, the page itself is only then in the document.
      const frame = requestAnimationFrame(() => {
        for (const slug of slugs) {
          const el = document.getElementById(slug)
          if (el) observer.observe(el)
        }
      })
      onCleanup(() => {
        cancelAnimationFrame(frame)
        observer.disconnect()
      })
    })

    return () => spy.dispose()
  })

  return (
    <aside
      class={() => cx(['pyreon-toc', props.class])}
      aria-label="On this page"
    >
      <nav class="pyreon-toc__nav">
        <ul class="pyreon-toc__list">
          {() =>
            filtered().map((h) => (
              <li class={cx(['pyreon-toc__item', `pyreon-toc__item--l${h.level}`])}>
                <a
                  href={`#${h.slug}`}
                  class={() =>
                    activeSlug() === h.slug
                      ? 'pyreon-toc__link pyreon-toc__link--active'
                      : 'pyreon-toc__link'
                  }
                  aria-current={() =>
                    activeSlug() === h.slug ? 'location' : undefined
                  }
                  onClick={handleClick(h.slug)}
                >
                  {h.text}
                </a>
              </li>
            ))
          }
        </ul>
      </nav>
    </aside>
  )
})
