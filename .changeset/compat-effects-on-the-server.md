---
'@pyreon/react-compat': patch
'@pyreon/preact-compat': patch
'@pyreon/vue-compat': patch
'@pyreon/solid-compat': patch
'@pyreon/svelte-compat': patch
'@pyreon/reactivity': patch
---

Effects do not run during a server render, as in React. The same holds for the Preact, Vue, Solid and Svelte layers: a component runs on a server what it runs in the original library.

- React and Preact: no effect runs, no imperative handle is filled, and Preact's `componentDidMount` is not called. `useSyncExternalStore` never subscribes. A state that a component sets while it renders is in the answer.
- React: a component that reads a context without a provider is released after a server render.
- Vue: `onBeforeMount` and `onMounted` do not run. `watchEffect` and an `immediate` `watch` run once and are stopped. `flush: 'sync'` follows every change until the render ends. Any other watcher does not start. `watchEffect` accepts `{ flush }`, and stopping it twice runs its cleanup once, in a browser too.
- Solid: `createEffect` and `onMount` do not run. `createMemo`, `createRenderEffect` and `createComputed` run once. `createRenderEffect` accepts an initial value. Inside `createRoot`, `onCleanup` and the cleanup of `from` belong to that root. Outside a component this also holds for `from` in a browser.
- **You can notice this in Solid code:** an error in `createMemo`, `createRenderEffect`, `createComputed` or in the source of a resource now fails the page on a server, as in Solid; inside `<Suspense>` in a stream, the fallback stays. Before, it was logged and the page rendered without the value.
- Svelte: `onMount`, `beforeUpdate` and `afterUpdate` do not run. The component lets go of the stores it subscribed to.
- Solid's `onCleanup` and Svelte's `onDestroy` run when the request ends: after the render, or at the end of your own `runWithRequestContext`.
- Vue, Solid and Svelte: a cleanup that throws is reported and the others still run, in a browser too.
- Vue's `provide` and `inject` and Svelte's context functions compare the keys themselves.

`@pyreon/react-compat`, `@pyreon/preact-compat` and `@pyreon/vue-compat` now need the same version of `@pyreon/reactivity`, as the Solid and Svelte layers already do.
