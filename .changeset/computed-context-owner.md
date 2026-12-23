---
'@pyreon/reactivity': minor
'@pyreon/runtime-dom': patch
'@pyreon/runtime-server': patch
---

`computed()` resolves context where it was created, as `effect()` does, in the browser and during a server render. A computed that was evaluated outside a component (first read in an event handler, or recomputed after a change) used to get the default of every `useContext()` in its body, and did not track the provided value. That also affected everything that reads context when it is called, such as `formatNumber()` from `@pyreon/format` and `locale()` from `@pyreon/ambient`.

**Behaviour change:** a computed created above a provider no longer sees it. In

```tsx
const German = (props) => {
  provideLocale('de')
  return props.children
}
const App = () => {
  const price = computed(() => formatNumber(1234.5))
  return <German>{() => price()}</German>
}
```

`price` now uses the locale that `App` itself runs under. Before, it used the provider on the first read and the default after the next change. The same holds for a computed created before the `provide()` call of its own component. Create the computed below the provider, or use a plain function `() => formatNumber(1234.5)`, which resolves where it is called.

Some computeds have no creation place, and resolve where they are read: one created outside any component, one created after an `await` in an async component, and one whose page is gone (a store's computed that outlived the page that first used it).
