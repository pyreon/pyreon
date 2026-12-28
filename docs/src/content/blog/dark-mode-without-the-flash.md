---
title: "Dark mode without the flash: stop the wrong theme on first paint"
description: "Why dark mode flashes white on page load and three fixes: CSS only, a blocking inline script, or a cookie read on the server, plus the hydration trap to avoid."
date: 2026-12-19
slug: dark-mode-without-the-flash
tags: [css, ssr, webdev, javascript]
cover: /blog/covers/dark-mode-without-the-flash.png
---

Dark mode flashes because the page paints before your code knows which theme the visitor chose. The fix is to decide the theme **before the first paint**: with CSS alone if you follow the system setting, with a tiny blocking script in `<head>` that applies the saved choice to `<html>` before anything renders, or with a cookie the server reads so the HTML arrives with the right theme already in it. Whatever you pick, style the theme from CSS, not from JavaScript that runs after the page has rendered.

This guide explains where the flash comes from, the three fixes and their trade-offs, the hydration trap that follows them, and how a Pyreon app does it.

## Why does my dark mode flash white on page load?

A typical setup stores the visitor's choice in `localStorage` and applies it in a component lifecycle hook: `useEffect` in React, `onMounted` in Vue, `onMount` in Svelte or Solid. Those hooks run once your JavaScript has loaded and rendered, and the page is often already on screen by then. React's `useEffect` usually runs after the browser has painted, even in a client-only app.

Server rendering and static HTML make it worse. The server cannot read `localStorage`, so it renders the default theme, and the browser paints that HTML as soon as it arrives, long before your bundle has downloaded. The first frames use the default theme, then the hook flips it. On a fast machine that is a flicker; on a slow phone it is a bright page for a moment, on every full page load.

## Fix 1: follow the system setting with CSS only

If you do not offer a toggle, you need no JavaScript at all. The browser knows the system preference before it paints:

```css
:root {
  color-scheme: light dark;
  --bg: #ffffff;
  --fg: #16161a;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0a0a0e;
    --fg: #f4efe6;
  }
}

body {
  background: var(--bg);
  color: var(--fg);
}
```

`color-scheme` matters more than it looks: it tells the browser to draw form controls, scrollbars and the default canvas in the matching scheme. Adding `<meta name="color-scheme" content="light dark">` to `<head>` lets it pick the canvas colour before your stylesheet has even loaded.

## Fix 2: a blocking inline script in `<head>`

Once there is a toggle, the choice lives somewhere the CSS cannot see. The standard fix is a few lines of plain JavaScript, inline and synchronous (not `defer`, `async` or `type="module"`), placed early in `<head>`:

```html
<script>
  try {
    var saved = localStorage.getItem('theme')
    var dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  } catch (e) {}
</script>
```

The browser runs it while parsing, so `<html data-theme="dark">` exists before the first paint. The CSS then keys off the attribute (`:root[data-theme='dark'] { … }`) instead of the media query. The `try` matters: `localStorage` throws in some private modes and sandboxed frames, and an exception here must never break the page.

**How to tell the script is in the wrong place:** reload with the network throttled to a slow profile in DevTools. If the page shows the light theme first, the script is `defer`, `async` or `type="module"`, sits in `<body>` after content, or the theme is still applied from a component hook. If it never applies at all under your production CSP, the console shows a `Refused to execute inline script` violation.

Two costs to know. The script blocks parsing, so keep it tiny and free of imports. And a strict Content-Security-Policy blocks inline scripts: allow this one by its hash, since a nonce cannot work on static HTML that is the same for everyone.

## Fix 3: read a cookie on the server

If the choice is stored in a cookie, the server can write `data-theme` into the HTML it sends, and there is nothing to fix up in the browser. It is the cleanest result and the most constrained one:

- **It only works where HTML is rendered per request.** A prerendered page, an ISR cache entry or a CDN-cached response is one HTML for everyone; it cannot carry each visitor's theme. Caching such a page by URL serves the first visitor's theme to everyone after them.
- **The first visit has no cookie.** You still need the system preference, so the CSS from fix 1 (or the script from fix 2) remains the fallback.
- **Every response varies by cookie**, which affects your cache headers.

Most sites with static or cached pages use fix 2. Fix 3 suits apps that already render every page per request, such as signed-in dashboards.

## The trap after the flash: theme-dependent markup and hydration

Even with the right colours on first paint, a component that **renders different markup** per theme (a sun icon vs a moon icon, the label "Dark" vs "Light") can still flicker or trigger a hydration mismatch. The server rendered one version because it did not know the theme; the browser's first render picks the other.

The fix is the same idea again: let CSS decide. Render both icons and hide one:

```css
:root[data-theme='dark'] .icon-moon,
:root:not([data-theme='dark']) .icon-sun {
  display: none;
}
```

If a piece of UI must be computed in JavaScript from the theme, render a neutral version on the server and switch after mount. [How to find and fix a hydration mismatch](https://pyreon.dev/blog/how-to-fix-a-hydration-mismatch) covers this class of bug in depth.

## How do I add dark mode without a flash in Pyreon?

`@pyreon/zero` ships fix 2 as a theme system. Turn on the pre-paint script in the config:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [pyreon(), zero({ mode: 'ssg', colorMode: true })],
}
```

`colorMode: true` injects the script at the top of every page's `<head>`, so it runs before the stylesheets paint. It reads the saved choice (or the system preference), then sets `data-theme` and `color-scheme` on `<html>`. Style against the attribute as above, and use the signals in components:

```tsx
import { ColorModeToggle, colorMode, setColorMode } from '@pyreon/zero'

export function ThemeControls() {
  return (
    <div class="theme-controls">
      <ColorModeToggle />
      <button type="button" aria-pressed={colorMode() === 'system' ? 'true' : 'false'} onClick={() => setColorMode('system')}>
        Use system setting
      </button>
    </div>
  )
}
```

`colorMode()` is the stored preference (`'light'`, `'dark'` or `'system'`) and `resolvedColorMode()` is what it resolves to, following the operating system live when the preference is `'system'`. `<ColorModeToggle>` starts it for you; without one, call `initColorMode()` in a layout. Dual favicons marked with `data-favicon-theme` switch with the mode, before paint and after.

*Updated for Pyreon 0.60. Up to 0.59 the option is `theme: true`, and the exports are called `theme`, `setTheme`, `resolvedTheme`, `initTheme`, `ThemeToggle` and `themeScriptCspHash`. `pyreon upgrade` renames them.*

A few details that save time:

- **Strict CSP:** add `colorModeScriptCspHash` (exported from `@pyreon/zero`) to `script-src`, for example `cspMiddleware({ directives: { scriptSrc: ["'self'", colorModeScriptCspHash] } })` from `@pyreon/zero/csp`. The hash is checked against the script by a test, so it cannot go stale.
- **On the server**, `resolvedColorMode()` returns the server default (light, or whatever `setSSRColorModeDefault()` sets), because the server does not know the visitor. That is why visuals belong in CSS keyed on `data-theme`.
- **Writing it on the server (fix 3):** from 0.56, `useHead({ htmlAttrs })` from `@pyreon/head` is written into the served `<html>` tag, so a route rendered per request can put a theme it read from a cookie there. Do not do that on an ISR or prerendered route: the cached HTML carries the attribute of whichever render filled it.

## Checklist: dark mode without a flash

- [ ] Theme colours are CSS custom properties keyed on `prefers-color-scheme` or a `data-theme` attribute, never set from a component effect.
- [ ] `color-scheme` is set, so form controls and scrollbars match.
- [ ] With a toggle: an inline, synchronous script in `<head>` before the stylesheets applies the saved choice, wrapped in `try`.
- [ ] Under a strict CSP, that script is allowed by hash.
- [ ] Theme-dependent markup is decided by CSS, or rendered neutral on the server and switched after mount.
- [ ] Per-visitor theme in server HTML only on routes rendered per request, never on cached ones.

Choosing which routes are rendered per request is its own decision; [SSR vs SSG vs ISR vs SPA](https://pyreon.dev/blog/ssr-vs-ssg-vs-isr-vs-spa) has a table for it.

The theme API is documented under [Theme System in the Zero docs](https://pyreon.dev/docs/zero#theme-system), and `htmlAttrs` in the [head docs](https://pyreon.dev/docs/head). Try it in a fresh app: `npm create @pyreon/zero@latest`.
