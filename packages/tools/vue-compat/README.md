# @pyreon/vue-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

Vue 3 Composition API shim — write Vue-style code that runs on Pyreon's reactive engine.

`@pyreon/vue-compat` provides the Vue 3 Composition API surface (`ref`, `shallowRef`, `computed`, `reactive`, `shallowReactive`, `readonly`, `shallowReadonly`, `toRef`, `toRefs`, `toRaw`, `toValue`, `unref`, `isRef`, `isReactive`, `isReadonly`, `isProxy`, `markRaw`, `triggerRef`, `watch`, `watchEffect`, lifecycle hooks `onMounted` / `onUnmounted` / `onUpdated` / `onBeforeUpdate` / `onBeforeMount` / `onBeforeUnmount` / `onServerPrefetch`, `nextTick`, `provide` / `inject` / `hasInjectionContext`, `defineComponent`, `defineAsyncComponent`, `createApp`, `effectScope` / `getCurrentScope` / `onScopeDispose`, error/render-track hooks, `<Teleport>`, `<KeepAlive>`, `<Transition>`) all running on Pyreon's reactive engine. **This is a runtime shim, not Vue** — it covers what code imports, NOT the Single-File Component compiler. `.vue` files require a separate SFC compiler.

**What it is for:** moving a Vue app to Pyreon step by step. The components you have go on working while new ones are written in Pyreon. It does not make an app smaller: a page with one counter is about 30 KB (gzip) with this layer, about 22 KB with Vue 3.5, and about 17 KB written in Pyreon.

## Install

```bash
bun add @pyreon/vue-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -D vite @pyreon/vite-plugin
```

## Quick start

**1. Turn the layer on** in the Vite config:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'vue' })] })
```

The option points every import from `vue` to this package, and it lets the layer handle the JSX of your app.

**2. Keep your code.** The imports stay as they are:

```tsx
import { computed, createApp, defineComponent, onMounted, ref, watch } from 'vue'

const Counter = defineComponent({
  name: 'Counter',
  setup() {
    const count = ref(0)
    const doubled = computed(() => count.value * 2)

    watch(count, (value, previous) => {
      console.log(`count: ${previous} -> ${value}`)
    })

    onMounted(() => console.log('Counter is on the page'))

    return () => (
      <button class="counter" onClick={() => count.value++}>
        {count.value} times two is {doubled.value}
      </button>
    )
  },
})

createApp(Counter).mount('#app')
```

Components are functions with JSX: the layer does not read `.vue` files. You can also import from `@pyreon/vue-compat` directly, which is the same code. **With TypeScript**, set `"jsxImportSource": "@pyreon/vue-compat"` in `tsconfig.json`, and add a `src/compat.d.ts` that gives the imports of `vue` the types of this package: see [Compat layers](https://pyreon.dev/docs/typescript#compat-layers).

## Subpath exports

| Subpath                              | Surface                                                                                       |
| ------------------------------------ | --------------------------------------------------------------------------------------------- |
| `@pyreon/vue-compat`                 | Full Composition API surface — see API table below                                             |
| `@pyreon/vue-compat/jsx-runtime`     | JSX automatic runtime (`jsx`, `jsxs`, `Fragment`)                                              |
| `@pyreon/vue-compat/jsx-dev-runtime` | Dev variant — same runtime                                                                     |

## API surface

| Category         | Exports                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Refs             | `ref`, `shallowRef`, `triggerRef`, `customRef`, `isRef`, `unref`, `toValue`, `toRef`, `toRefs` |
| Computed         | `computed` (getter form + writable `{ get, set }` form)                                       |
| Reactive         | `reactive`, `shallowReactive`, `readonly`, `shallowReadonly`, `toRaw`, `markRaw`, `isReactive`, `isReadonly`, `isProxy`, `isShallow` |
| Watchers         | `watch`, `watchEffect`, `watchPostEffect`, `watchSyncEffect`, `WatchOptions`                   |
| Lifecycle        | `onMounted`, `onUnmounted`, `onUpdated`, `onBeforeUpdate`, `onBeforeMount`, `onBeforeUnmount`, `onServerPrefetch`, `onErrorCaptured`, `onRenderTracked`, `onRenderTriggered` |
| Scheduling       | `nextTick`                                                                                     |
| DI               | `provide`, `inject`, `hasInjectionContext`                                                     |
| Components       | `defineComponent`, `defineAsyncComponent`, `getCurrentInstance`, `useAttrs`, `useSlots`, `createApp(App, props?)` |
| Scope            | `effectScope`, `getCurrentScope`, `onScopeDispose`                                             |
| Built-ins        | `Teleport`, `KeepAlive`, `Transition`, `TransitionGroup`, `Suspense`                           |
| JSX              | `h`, `Fragment`                                                                                |

## Scope

This is a **runtime** shim. It covers what code imports at runtime — the same boundary `@pyreon/solid-compat` draws around Solid's compiler.

- ✅ Composition API — `ref`, `computed`, `reactive`, `watch`, lifecycle, `provide` / `inject`, `effectScope`
- ✅ `defineComponent` (typed; the `props` option applies `default` and Boolean casting and warns in development for `required` / `type` / `validator`) + `defineAsyncComponent` (incl. `loadingComponent` / `errorComponent` / `delay` / `timeout` / `suspensible` / `onError`, Vue 3 semantics; the server always waits for the load)
- ✅ `createApp(component, props)` — mount via `.mount(selector)`
- ✅ Built-in components — `Teleport`, `KeepAlive`, `Transition`
- ❌ `.vue` Single-File Component compiler
- ❌ `<script setup>` syntax (compiler construct)
- ❌ Options API class-component lifecycle (`data`, `methods`, `computed` block, `created`, `beforeDestroy`, …)
- ❌ Template directives (`v-if`, `v-for`, `v-model`) — use JSX equivalents

## How a component updates

As in Vue, since 0.64:

- `setup()` runs once. After a change only the render functions run that read what has changed, in a component or in a store outside of it.
- `props` is one object that always has the newest values.
- The elements stay and get their new text and attributes, so a field keeps the focus and the cursor. A child stays with its state as long as it has the same place and the same `key`.
- `ref()` is deep: `list.value.push(row)` is a change. `shallowRef()` is not.
- Watchers run before the render, `mounted` and `updated` when the page shows it, children first.

A component may also return its elements without a render function, `function Counter() { … return <p>{n.value}</p> }`. Such a body runs again as a whole, and `ref()`, `watch()` and the others return what they made in the first run, by the order of the calls.

## Gotchas

- **Pyreon's own hooks work here**: `useForm()` or `useQuery()` in a `setup()` is called once and lasts as long as the component, and a `ref` is a signal for it. [More](https://pyreon.dev/docs/vue-compat#pyreons-own-hooks-in-a-component).
- **A component of Pyreon runs once**: a `ref` that its body reads directly keeps the value it had. Read it in a function, `{() => count.value}`.
- **A `<For>` keeps its rows as long as it gets the same row function.** Define it in `setup()`, or use `rows.value.map()`.
- **`readonly()` throws on a write**, where Vue warns and ignores it.
- **Undeclared props do not reach the root element.** Vue puts `class`, `id` and listeners such as `onClick` there when a component does not declare them. Here they are only in `attrs`: write `<button {...attrs}>`.
- **Two kinds of template ref are missing**: a `ref` on a component stays `null`, and a string ref does nothing.
- **`onRenderTracked` and `onRenderTriggered`** can be imported but never run.

## Documentation

Full docs: [pyreon.dev/docs/vue-compat](https://pyreon.dev/docs/vue-compat) (or `docs/src/content/docs/vue-compat.md` in this repo).

## License

MIT
