---
'@pyreon/core': patch
'@pyreon/form': minor
'@pyreon/head': minor
'@pyreon/i18n': minor
'@pyreon/query': minor
---

Children of a provider switch. In `<QueryClientProvider client={client}>{user() ? <App /> : <Login />}</QueryClientProvider>` the page stayed at the first answer for ever, also after signing in or out. The same was true below `<FormProvider>`, `<I18nProvider>`, `<HeadProvider>`, `<HydrationBoundary>`, `<IsRestoringProvider>`, `<PersistQueryClientProvider>` and `<QueryErrorResetBoundary>`.

`<HydrationBoundary>` also takes a new `state`: when a loader ran again, its data goes into the client, and data the page has fetched since stays when it is newer. Paused mutations go in once, with the first `state` that is not empty. After `resetScope('user')`, a `state` object that was in a client before is left out.

**Breaking:** a function child of these providers is followed like every other function child, so it runs again and has no mount and no unmount. Hooks that were called straight in it belong in a component; development warns where they are not.

```tsx
// before
<QueryClientProvider client={client}>{() => { const user = useQuery(options); return <p>{user.data()}</p> }}</QueryClientProvider>
// after
const User = () => { const user = useQuery(options); return <p>{user.data()}</p> }
<QueryClientProvider client={client}><User /></QueryClientProvider>
```
