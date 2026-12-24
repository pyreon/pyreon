# Examples

Every example is a private workspace package (`@pyreon/example-*`). The top level holds the apps worth reading, the native apps and the benchmark harnesses; `compat/` holds one app per framework compat layer, and `fixtures/` holds apps that exist for a test suite and are not written to be read. This index lists every one. Code that needs an example's directory goes through `scripts/example-dirs.ts`, which fails on a missing example.

New to Pyreon? Scaffold an app with `bun create @pyreon/zero`, then read [app-showcase](./app-showcase/), then the reference app that matches your render mode: [hn-clone](./hn-clone/) (SSG), [kanban](./kanban/) (SPA), [islands-showcase](./islands-showcase/) (islands).

Run any app from the repo root after `bun install`:

```bash
cd examples/<name>
bun run dev        # most apps; native hosts use build/check, see their README
```

These apps run inside this repository. They use the packages from the source folders next to them, so a copied folder does not install anywhere else. For your own project, start with the scaffolder and take the parts you like from here.

Several apps use [Plain Mode](https://pyreon.dev/docs/plain-mode) (`state` and `derived` from `@pyreon/core/plain`), an experimental way to write signals. The documentation teaches `signal` and `computed`, and so should your first app.

Examples are never published and never versioned: `.changeset/config.json` ignores `@pyreon/example-*`, so they carry no `CHANGELOG.md`.

## Start here

| Example | What it shows |
| --- | --- |
| [app-showcase](./app-showcase/) | One Zero app with about 30 packages in real feature slices (blog, shop, kanban, chat, flow, …); `/chat/live` is the chat against a real server (SSE stream, optimistic send) |
| [hn-clone](./hn-clone/) | A Hacker News reader: many pages, live data from a public API, bookmarks, search |
| [kanban](./kanban/) | A board you change all the time: nested data with state-tree, dragging with dnd, saved in the browser |
| [collab-board](./collab-board/) | Real-time collaboration with `@pyreon/sync` |
| [islands-showcase](./islands-showcase/) | Six islands on one page, each waking up at a different moment |
| [ui-showcase](./ui-showcase/) | A gallery of the components in `@pyreon/ui-components`, which is not on npm |
| [fundamentals-playground](./fundamentals-playground/) | Small demos of the fundamentals packages. A test suite uses it, and it is not written to be read |
| [lathe-bookshelf](./lathe-bookshelf/) | An app generated from `openapi.yaml` by `@pyreon/lathe` |
| [atlas-workshop](./atlas-workshop/) | The `@pyreon/atlas` component workbench over a rocketstyle kit |

## Migrating from another framework

Each app uses the other framework's API and runs on its Pyreon compat layer. Each one is also that layer's e2e fixture, in dev and against the shipped `lib/`.

| Example | Compat layer |
| --- | --- |
| [compat/react](./compat/react/) | `@pyreon/react-compat` |
| [compat/preact](./compat/preact/) | `@pyreon/preact-compat` |
| [compat/vue](./compat/vue/) | `@pyreon/vue-compat` |
| [compat/solid](./compat/solid/) | `@pyreon/solid-compat` |
| [compat/svelte](./compat/svelte/) | `@pyreon/svelte-compat` |

## Multiplatform: one source, web + iOS + Android

One `.tsx` source compiled by PMTC to SwiftUI and Jetpack Compose, plus a web host. `bun create @pyreon/multiplatform` scaffolds this as one directory (`src/`, `ios/`, `android/`, web entry). Every app here uses that layout. The analytics and viz apps that were compile-only now live as `packages/native/compiler/src/fixtures/showcase-{analytics,viz}.tsx`.

| App | Source | Hosts | Role |
| --- | --- | --- | --- |
| Tasks | [native-tasks](./native-tasks/) (`src/`) | web (root) · iOS (`ios/`) · Android (`android/`), one package | The multi-feature showcase: store, editors, charts. Device-gated; the web build is e2e-tested |
| Today | [native-showcase](./native-showcase/) (`src/`) | web (root) · iOS (`ios/`) · Android (`android/`), one package | The pyreon.dev home-page demo. CI builds both native hosts; its device tests are not run in CI yet |
| TodoMVC | [native-todomvc](./native-todomvc/) (`src/`) | web (root) · iOS (`ios/`) · Android (`android/`), one package | The oldest PMTC device gate, with the Android R8 release lane and the iOS device-SDK archive lane |
| Counter | [native-counter](./native-counter/) (`src/`) | iOS (`ios/`) · Android (`android/`), one package | Device APIs: geolocation, haptics, share, picker. Device-gated |
| Router demo | [native-router-demo](./native-router-demo/) (`src/`) | web (root) · iOS (`ios/`) · Android (`android/`), one package | Router, tabs, websocket, audio. Device-gated; the web build is e2e-tested |
| Finance | [native-finance](./native-finance/) (`src/`) | iOS (`ios/`) · Android (`android/`), one package | Real-app device gate: auth, form, store, routing |

## Test fixtures

Apps in `examples/fixtures/` exist for a test suite. They are not written to be read; change them together with the suite that uses them.

| Fixture | Used by |
| --- | --- |
| [fixtures/playground](./fixtures/playground/) | The root `bun run test:e2e` core-runtime suites and `verify-modes` |
| [fixtures/ssr-showcase](./fixtures/ssr-showcase/) | The Zero render-mode matrix: `verify-modes`, SSR/ISR/SSG/HMR/islands e2e suites, `zero-app-budgets.json` |
| [fixtures/orders-page](./fixtures/orders-page/) | `bun run test:e2e:orders-page`: one list page whose filter form, table, query and URL cells share one `search`, on the SSR and the ISR server |
| [fixtures/edge-runtimes](./fixtures/edge-runtimes/) | `bun run test:e2e:edge-runtimes`, one build per edge adapter |
| [fixtures/sign-out](./fixtures/sign-out/) | `bun run test:e2e:sign-out`: an SSR app with one user's data in every package that holds some, signed out in every way and used by the next user in the same tab |
| [fixtures/pwa-offline](./fixtures/pwa-offline/) | `bun run test:e2e:pwa-offline`: an SSG build with `zero({ pwa })`, a persisted query cache and an offline mutation, driven through offline reloads and a simulated deploy |
| [fixtures/cssvars](./fixtures/cssvars/) | The CSS-variables theming e2e suite and `scripts/bench-cssvars.ts` |
| [fixtures/perf-dashboard](./fixtures/perf-dashboard/) | `@pyreon/perf-harness` journeys (`perf.yml`) and the leak sweep (`leak-sweep.yml`) |
| [fixtures/sync-yjs](./fixtures/sync-yjs/) | The `@pyreon/sync` CRDT e2e suites (surgical update, merge, state-vector catch-up) |
| [fixtures/cpa/app](./fixtures/cpa/app/) · [fixtures/cpa/blog](./fixtures/cpa/blog/) · [fixtures/cpa/dash](./fixtures/cpa/dash/) | `create-zero` output for `bun run test:e2e:cpa`, exactly what the scaffolder emits plus declared fixture-only files. Regenerate with `bun scripts/scaffold-cpa-fixtures.ts`; `--check` (validate-fast) fails on drift. The `--compat` variants are scaffolded fresh by `scripts/scaffold-smoke.ts` instead of committed |

## Benchmarks

Harnesses behind the numbers in [`BENCHMARKS.md`](../BENCHMARKS.md). Read `.agents/guides/benchmarks/README.md` before running one.

| Harness | Measures |
| --- | --- |
| [benchmark](./benchmark/) | The DOM, SSR, hydration, bundle and charts suites, plus probe scripts |
| [real-bench](./real-bench/) | A catalogue app in six frameworks (bundle, time to interactive, memory) and a TodoMVC-shaped app against real React DOM |
| [form-bench](./form-bench/) | A 12-field form against six form libraries |
| [stacks-bench](./stacks-bench/) | Zero against eight meta-frameworks, each on its own server |
