# Islands

One page of plain HTML with six [islands](https://pyreon.dev/docs/guides/islands) on it. Each island wakes up at a different moment, and until then the browser does not run its code.

| Island | Wakes up | File |
| --- | --- | --- |
| Counter | right away (`load`) | [`Counter.tsx`](./src/components/Counter.tsx) |
| Clock | when the browser has nothing else to do (`idle`) | [`IdleClock.tsx`](./src/components/IdleClock.tsx) |
| Menu | on a narrow window (`media(…)`) | [`MobileMenu.tsx`](./src/components/MobileMenu.tsx) |
| Command palette | when you point at it, touch it or focus it (`interaction`) | [`CommandPalette.tsx`](./src/components/CommandPalette.tsx) |
| Comments | when you scroll to them (`visible`) | [`VisibleComments.tsx`](./src/components/VisibleComments.tsx) |
| Badge | never: it stays HTML (`never`) | [`StaticBadge.tsx`](./src/components/StaticBadge.tsx) |

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/islands-showcase
bun run dev
```

Open the network tab of your browser's developer tools and scroll down slowly. You can watch the scripts arrive.

## Read it in this order

1. **[`src/islands.ts`](./src/islands.ts)**: `island()` turns a component into an island and says when it wakes up. This is the whole setup.
2. **[`src/App.tsx`](./src/App.tsx)**: the page uses the islands like any other component.
3. **[`src/entry-client.ts`](./src/entry-client.ts)**: `hydrateIslandsAuto` finds all islands by itself.
4. **[`src/entry-server.ts`](./src/entry-server.ts)**: the server that renders the page.

This example uses `@pyreon/server` directly. With [Zero](https://pyreon.dev/docs/zero) you don't write the two entry files.

Some components use [Plain Mode](https://pyreon.dev/docs/plain-mode) (`state` from `@pyreon/core/plain`), an experimental way to write signals. In your own app, start with `signal`.

## Tests

`bun run test:e2e:islands` from the repository root checks in a real browser when each island wakes up.
