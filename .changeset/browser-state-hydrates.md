---
"@pyreon/reactivity": patch
"@pyreon/runtime-dom": patch
"@pyreon/storage": patch
"@pyreon/hooks": patch
---

A stored value and a hook that reads the browser are no longer reported as a hydration mismatch where the JSX reads them. This is about `useStorage` and `useSessionStorage`; `useWindowResize`, `useBreakpoint`, `useWindowScroll`, `useOnline`, `useDocumentVisibility`, `useAppState`, `useScreenOrientation`, `useSafeArea` and `useDeviceInfo`; and `supported()` / `canShare()` of the hooks that have it. A server cannot know these values, so a page that shows one differs from the HTML, and nobody made a mistake. In dev, the hydration overlay covered the page for every visitor with a stored value.

What the page shows is the same as before: the real value, as soon as it is hydrated. A mistake next to such a value is still reported. One inside the content that the value picks, such as the children of `<Show when={() => online()}>`, is not, as long as the value differs from the server's.

Still reported too: showing a value that was read once, by a `const` in the body, by a `computed` that something read before, or by the body of a React or Preact component. Read the signal in the JSX, or through a function.
