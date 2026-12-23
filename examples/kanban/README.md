# Kanban board

A board with columns and cards. You add and delete cards, drag them between columns, filter them, and everything is still there after a reload.

It shows how to keep nested data that changes a lot in one place, with [`@pyreon/state-tree`](https://pyreon.dev/docs/state-tree).

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/kanban
bun run dev
```

## Read it in this order

1. **[`src/lib/board.ts`](./src/lib/board.ts)**: the board. A Zod schema describes the data, and named actions such as `addCard` and `moveCard` are the only way to change it. The end of the file saves the board in the browser and follows changes made in another tab.
2. **[`src/routes/index.tsx`](./src/routes/index.tsx)**: the page. The filter text lives in the address (`?q=…`), so you can share a filtered board.
3. **[`src/components/BoardColumn.tsx`](./src/components/BoardColumn.tsx)** and **[`src/components/CardItem.tsx`](./src/components/CardItem.tsx)**: dragging with [`@pyreon/dnd`](https://pyreon.dev/docs/dnd). A column is a place to drop a card, a card is something to drag.

## Good to know

- The app uses `mode: 'spa'`: everything happens in the browser, and there is no server.
- For a list in which you only change the order, `useSortable` from `@pyreon/dnd` is shorter.
- The components use [Plain Mode](https://pyreon.dev/docs/plain-mode) (`state` and `derived` from `@pyreon/core/plain`), an experimental way to write signals. In your own app, start with `signal` and `computed`.
- For a board that several people edit at the same time, see [collab-board](../collab-board/).

## Tests

`bun run test:e2e:kanban` from the repository root opens the app in a real browser.
