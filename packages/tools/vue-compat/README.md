# @pyreon/vue-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

Vue 3 Composition API shim — write Vue-style code that runs on Pyreon's reactive engine.

`@pyreon/vue-compat` provides the Vue 3 Composition API surface (`ref`, `shallowRef`, `computed`, `reactive`, `shallowReactive`, `readonly`, `shallowReadonly`, `toRef`, `toRefs`, `toRaw`, `toValue`, `unref`, `isRef`, `isReactive`, `isReadonly`, `isProxy`, `markRaw`, `triggerRef`, `watch`, `watchEffect`, lifecycle hooks `onMounted` / `onUnmounted` / `onUpdated` / `onBeforeUpdate` / `onBeforeMount` / `onBeforeUnmount` / `onServerPrefetch`, `nextTick`, `provide` / `inject` / `hasInjectionContext`, `defineComponent`, `defineAsyncComponent`, `createApp`, `effectScope` / `getCurrentScope` / `onScopeDispose`, error/render-track hooks, `<Teleport>`, `<KeepAlive>`, `<Transition>`) all running on Pyreon's reactive engine. **This is a runtime shim, not Vue** — it covers what code imports, NOT the Single-File Component compiler. `.vue` files require a separate SFC compiler.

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

Components are plain functions returning JSX that run on Pyreon's reactive engine.

## Gotchas

- **Pyreon's own hooks work here and last**: a `useForm()` keeps what was typed and a `useQuery()` asks once, with the options of the last run. A bare `signal()` in the body starts over with each run, like a `let`: keep state in `ref()`. [More](https://pyreon.dev/docs/vue-compat#pyreons-own-hooks-in-a-component).
- **`.value` reads/writes work** because Pyreon signals wrap a value getter/setter to match Vue's ref shape.
- **`reactive(obj)` returns a Proxy** that delegates to Pyreon signals — mutating `obj.x = 5` triggers subscribers as Vue does.
- **`watch` deps are tracked automatically** for function sources. For an array of sources, the watcher fires when any one changes.
- **`createApp(App).mount(selector)`** maps to Pyreon's `mount()` and returns a function that takes the app off the page.
- **Undeclared props do not reach the root element.** Vue puts `class`, `id` and listeners such as `onClick` there when a component does not declare them. Here they are only in `attrs`: write `<button {...attrs}>`.
- **Not every hook does something.** `onBeforeMount` runs together with `onMounted`, and `onBeforeUnmount` with `onUnmounted`. `onRenderTracked` and `onRenderTriggered` can be imported but never run.

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. In `@pyreon/vue-compat` the child is a new instance: its `ref` / `reactive` state created in `setup()` starts over and its DOM is rebuilt. A prop's default factory (`default: () => ({ … })`) runs again for the new instance, so the child gets a new default object, and changes made to the previous one are gone; within one instance the factory runs once, across the component's own re-renders. Vue keeps the child and updates it.

What works today:

- Keep state that must survive in a store, or in a `ref`, `reactive` or signal created outside the component. Read it in a function, `{() => count.value}`: a component does not render again when such state changes, so `{count.value}` keeps the old value (Vue follows it). Or lift the state into the parent and pass it down.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Documentation

Full docs: [pyreon.dev/docs/vue-compat](https://pyreon.dev/docs/vue-compat) (or `docs/src/content/docs/vue-compat.md` in this repo).

## License

MIT
