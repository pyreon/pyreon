# Hacker News reader

A fast reader for [Hacker News](https://news.ycombinator.com): the five story lists, comment threads, user pages, search and bookmarks. The stories are live, from the public [HNPWA API](https://github.com/tastejs/hacker-news-pwas).

It shows how a [Zero](https://pyreon.dev/docs/zero) app with several pages fits together when all its data comes from somebody else's API.

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/hn-clone
bun run dev
```

## Read it in this order

1. **[`src/lib/api.ts`](./src/lib/api.ts)**: the API, as three small typed functions.
2. **[`src/routes/index.tsx`](./src/routes/index.tsx)** and **[`src/components/FeedPage.tsx`](./src/components/FeedPage.tsx)**: one component draws all five lists. It loads a page of stories with `useQuery` and keeps the page number in the address.
3. **[`src/routes/item/[id].tsx`](./src/routes/item/%5Bid%5D.tsx)**: a story with its comments. Long threads draw only the comments on the screen, in [`VirtualizedComments.tsx`](./src/components/VirtualizedComments.tsx).
4. **[`src/lib/bookmarks.ts`](./src/lib/bookmarks.ts)**: a store that survives a reload and follows changes made in another tab.
5. **[`src/routes/_layout.tsx`](./src/routes/_layout.tsx)**: the frame around every page, with translations, keyboard shortcuts and messages. Press `?` in the app for the list of shortcuts.

## Good to know

- The app uses `mode: 'ssg'`: the build writes an HTML file for each list. The stories themselves load in the browser. Story and user pages use `renderMode = 'spa'`, because nobody knows their addresses while building.
- Some components use [Plain Mode](https://pyreon.dev/docs/plain-mode) (`state` and `derived` from `@pyreon/core/plain`), an experimental way to write signals. In your own app, start with `signal` and `computed`.

## Tests

`bun run test:e2e:hn-clone` from the repository root opens the app in a real browser.
