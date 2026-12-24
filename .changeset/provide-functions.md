---
'@pyreon/form': minor
'@pyreon/i18n': minor
'@pyreon/permissions': minor
'@pyreon/query': minor
'@pyreon/router': minor
'@pyreon/head': minor
'@pyreon/charts': minor
'@pyreon/meta': minor
---

A function next to every provider component

`provideForm`, `provideI18n`, `providePermissions`, `provideQueryClient`, `provideRouter`, `provideHead` and `provideChartTheme` do what the provider component does, from the setup of your own component:

```tsx
function App(props: { children?: VNodeChild }) {
  provideQueryClient(client)
  provideI18n(i18n)

  return <>{props.children}</>
}
```
