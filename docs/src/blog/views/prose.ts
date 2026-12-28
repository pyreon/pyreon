import { el, pair, tone, type ModeFn } from '../../site/kit/bases'
import { breakpoints, font, gradient, layout, radius, space, syntax, text, touch, weight } from '../../site/theme'

/** Width of a bench block's number column (fits `130 µs`, `17.2 KB`, `34.7×` at 34px). */
const BENCH_NUMBER = '8.5rem'

/**
 * Reading styles for a post body: the markdown pipeline's plain elements (p,
 * h2, lists, blockquote, tables, Shiki code blocks) in the site's type scale
 * and colours, both themes. The measure is capped at 68ch of 18px text.
 *
 * Code blocks: Shiki printed both themes into every token (inline `color` for light,
 * `--shiki-dark` for dark), so the dark page switches to the dark value. The
 * copy button is wired by the post's tools island (`PostTools.tsx`).
 */
const css = (m: ModeFn): string => `
  max-width: 68ch;
  font-family: ${font.sans};
  font-size: 18px;
  line-height: 1.75;
  color: ${tone(m, 'mist')};
  overflow-wrap: break-word;

  & > :first-child, & > :first-child > :first-child { margin-top: 0; }
  & p { margin: 0 0 22px; }
  & strong { color: ${tone(m, 'text')}; font-weight: ${weight.medium}; }
  & em { font-style: italic; }
  & a { color: ${tone(m, 'text')}; text-decoration: underline; text-decoration-color: ${tone(m, 'accent')}; text-decoration-thickness: 1px; text-underline-offset: 4px; border-radius: 2px; }
  & a:hover { text-decoration-thickness: 2px; color: ${tone(m, 'strong')}; }
  & a:focus-visible { outline: 2px solid ${tone(m, 'focus')}; outline-offset: 2px; }

  & h2, & h3 { color: ${tone(m, 'text')}; font-weight: ${weight.medium}; scroll-margin-top: ${layout.anchorOffset}px; text-wrap: balance; }
  & h2 { margin: 60px 0 18px; font-size: clamp(28px, 3.2vw, 38px); line-height: 1.12; letter-spacing: -.035em; }
  & h3 { margin: 40px 0 12px; font-size: 22px; line-height: 1.3; letter-spacing: -.02em; }
  & h2 a, & h3 a { color: inherit; text-decoration: none; }

  & ul, & ol { margin: 0 0 22px; padding-left: 24px; }
  & li { margin-bottom: 10px; padding-left: 4px; }
  & li > p { margin-bottom: 10px; }
  & li > ul, & li > ol { margin: ${space[125]}px 0 0; }
  & li::marker { color: ${tone(m, 'accent')}; }

  & blockquote { margin: 30px 0; padding: 2px 0 2px 22px; border-left: 3px solid ${tone(m, 'line2')}; color: ${tone(m, 'mist')}; font-size: 16px; line-height: 1.65; }
  & blockquote p { margin: 0 0 10px; }
  & blockquote p:last-child { margin-bottom: 0; }
  /* A pull quote: a blockquote that is one bold line (\`> **…**\`). Other quotes (notes, sources) stay at text size. */
  & blockquote:has(> p:only-child > strong:only-child) { margin: 38px 0; border-left-color: ${tone(m, 'accent')}; color: ${tone(m, 'strong')}; font-size: clamp(24px, 3vw, 32px); line-height: 1.3; letter-spacing: -.02em; text-wrap: balance; }
  & blockquote strong { font-weight: ${weight.medium}; color: ${tone(m, 'text')}; }
  & blockquote:has(> p:only-child > strong:only-child) strong { color: inherit; }

  /* \`::: bench\` (src/blog/bench.ts): one result per row, the bold number big in the ember gradient. */
  & .blog-bench { margin: 28px 0 30px; border: 1px solid ${tone(m, 'line')}; border-radius: ${radius.pane}px; background: ${tone(m, 'card')}; overflow: hidden; }
  & .blog-bench ul { list-style: none; margin: 0; padding: 0; }
  & .blog-bench li { margin: 0; padding: 14px 20px 14px calc(${BENCH_NUMBER} + 36px); border-bottom: 1px solid ${tone(m, 'line')}; color: ${tone(m, 'text')}; font-size: 16px; line-height: 1.5; }
  & .blog-bench li > p { margin: 0; }
  & .blog-bench li > strong:first-child, & .blog-bench li > p:first-child > strong:first-child { display: inline-block; width: ${BENCH_NUMBER}; margin-left: calc(-${BENCH_NUMBER} - 16px); margin-right: 12px; vertical-align: baseline; font-size: 34px; line-height: 1.1; font-weight: ${weight.medium}; letter-spacing: -.04em; font-variant-numeric: tabular-nums; white-space: nowrap; background-image: ${pair(m, gradient.ember)}; -webkit-background-clip: text; background-clip: text; color: transparent; }
  & .blog-bench > p:last-child { margin: 0; padding: 12px 20px; font-family: ${font.mono}; font-size: ${text.caption.size}px; line-height: 1.5; }
  & .blog-bench > p:last-child a { color: ${tone(m, 'mist')}; text-decoration: none; }
  ${touch.media} { & .blog-bench > p:last-child a { display: inline-flex; align-items: center; min-height: ${touch.tapTarget}px; } }
  & .blog-bench > p:last-child a:hover { color: ${tone(m, 'text')}; text-decoration: underline; text-decoration-color: ${tone(m, 'accent')}; }
  @media (max-width: ${breakpoints.sm - 0.02}px) {
    & .blog-bench li { padding-left: 20px; }
    & .blog-bench li > strong:first-child, & .blog-bench li > p:first-child > strong:first-child { display: block; width: auto; margin: 0 0 2px; }
  }

  & :not(pre) > code { font-family: ${font.mono}; font-size: .84em; padding: 2px 6px; border-radius: ${radius.small}px; background: ${tone(m, 'raised')}; color: ${tone(m, 'text')}; overflow-wrap: anywhere; }

  & hr { height: 1px; border: 0; margin: 48px 0; background: ${tone(m, 'line')}; }
  & img { max-width: 100%; height: auto; border-radius: ${radius.pane}px; }

  & .table-scroll { margin: 0 0 ${space[325]}px; }
  & table { border-collapse: collapse; font-size: 15px; line-height: 1.55; }
  & th, & td { padding: 10px 14px; border-bottom: 1px solid ${tone(m, 'line')}; text-align: left; vertical-align: top; }
  & th { color: ${tone(m, 'text')}; font-weight: ${weight.medium}; border-bottom-color: ${tone(m, 'line2')}; white-space: nowrap; }
  & td { min-width: ${layout.tableCellMin}; }
  & td code, & th code { overflow-wrap: normal; }

  & .code-block { --edge-bg: ${m(syntax.light.bg, syntax.dark.bg)}; position: relative; margin: 24px 0 30px; border: 1px solid ${tone(m, 'line')}; border-radius: ${radius.pane}px; background: ${m(syntax.light.bg, syntax.dark.bg)}; overflow: hidden; }
  & .code-block__header { height: 40px; padding: 0 16px; border-bottom: 1px solid ${tone(m, 'line')}; font-family: ${font.mono}; font-size: ${text.mono.size}px; line-height: 40px; color: ${tone(m, 'fog')}; }
  & .code-block::before { content: attr(data-lang); position: absolute; top: 0; left: 16px; height: 40px; font-family: ${font.mono}; font-size: ${text.mono.size}px; line-height: 40px; color: ${tone(m, 'fog')}; }
  & .code-block__gutter--empty { display: none; }
  & .code-block pre { width: max-content; min-width: 100%; margin: 0; padding: 18px 20px; background: transparent !important; font-family: ${font.mono}; font-size: 14px; line-height: 1.7; tab-size: 2; }
  & .code-block pre:focus-visible { outline: 2px solid ${tone(m, 'focus')}; outline-offset: -2px; }
  & .code-block pre code { font: inherit; background: none; padding: 0; }
  [data-theme='dark'] & .shiki span, [data-theme='dark'] & .shiki { color: var(--shiki-dark, inherit) !important; }
  & .code-block__copy { position: absolute; top: 6px; right: 8px; height: 28px; padding: 0 12px; border: 1px solid ${tone(m, 'line2')}; border-radius: ${radius.pill}px; background: transparent; color: ${tone(m, 'mist')}; font-family: ${font.mono}; font-size: 11.5px; cursor: pointer; }
  ${touch.media} { & .code-block__copy { height: ${touch.tapTarget}px; } }
  ${touch.media} { & a { padding-top: ${touch.linkPad}; padding-bottom: ${touch.linkPad}; margin-top: calc(-1 * ${touch.linkPad}); margin-bottom: calc(-1 * ${touch.linkPad}); } }
  & .code-block__copy:hover { color: ${tone(m, 'text')}; border-color: ${tone(m, 'lineHover')}; }
  & .code-block__copy:focus-visible { outline: 2px solid ${tone(m, 'focus')}; outline-offset: 2px; }
`

/** The post body wrapper. Block layout (not the kit's flex column), so margins between blocks collapse as in prose. */
export const PostProse = el
  .config({ name: 'BlogProse' })
  .attrs({ block: true })
  .theme((_t, m) => ({ display: 'block', minWidth: 0, extendCss: css(m) }))
