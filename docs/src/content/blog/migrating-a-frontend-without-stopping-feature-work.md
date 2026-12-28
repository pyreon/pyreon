---
title: "Migrating a frontend without stopping feature work: an incremental plan"
description: "Move a frontend to a new framework while the team keeps shipping: choosing seams, what compat layers can and cannot do, sequencing, progress metrics, rollback."
date: 2026-12-19
slug: migrating-a-frontend-without-stopping-feature-work
tags: [engineering-management, cto, migration, frontend]
cover: /blog/covers/migrating-a-frontend-without-stopping-feature-work.png
---

The migration plan that fails is the one with a freeze in it. "Six weeks of no features while we port" becomes twelve, the business loses patience halfway, and the codebase ends up in two frameworks with no plan for the second half.

The plan that works is incremental: the old and the new run side by side, every week moves a measurable slice, and feature work never stops. This is the strangler pattern applied to UI. Here is how to run it, what compatibility layers can and cannot carry, and how to tell whether you should migrate at all. Pyreon's compat packages are the worked example; the method applies to any target.

## First: should you migrate at all?

Do not start if any of these is true:

- **The pain is not the framework.** Slow pages caused by data fetching, a design system nobody owns, or missing tests move with you to the new stack.
- **You cannot name the gain in your own terms.** "Faster" and "modern" are not gains. "Our checkout re-renders the whole cart on every keystroke and we have spent three sprints on memoisation" is.
- **The app is in maintenance mode.** If little new code is written, the old framework's cost is mostly sunk.
- **You depend on libraries that use the old framework's internals,** and have no replacement plan for them.
- **Nobody owns the migration.** A side project with no owner becomes a permanent second framework.

If you pass, write down the one or two measurable gains you expect. They are your stop condition: if the first migrated slices do not show them, stop there and keep what you learned.

## Choose your seam

A strangler migration needs a seam: a boundary where requests or screens can go to either stack. There are three, from coarse to fine.

| Seam | How it works | Good for | Watch out for |
| --- | --- | --- | --- |
| **Route** | A reverse proxy or the router sends some paths to the new app, the rest to the old | Apps with clear page boundaries | Shared header, session and styles must exist in both |
| **Region** | The new framework mounts into one element of an old page | A widget, a dashboard panel | Two runtimes on one page; state crossing the boundary |
| **Component** | A compat layer runs old-style components on the new runtime | Moving everything at once, then rewriting file by file | Behaviour differences inside the compat layer |

Most teams combine them: route seams for the big moves, a compat layer for the long tail.

In Pyreon, the region seam is the ordinary `mount()` call from `@pyreon/runtime-dom`, which takes JSX and an element and returns an `unmount` function, so a new panel can live inside an old page and be removed cleanly. With `@pyreon/zero`, a route seam can also be a page that ships almost no JavaScript, using [islands](https://pyreon.dev/blog/islands-architecture-explained) for the interactive parts.

## What compat layers can and cannot do

A compat layer is the most tempting tool and the most misunderstood. Pyreon ships five: `@pyreon/react-compat`, `preact-compat`, `vue-compat`, `solid-compat` and `svelte-compat`. Their docs describe them as "near-full public-API parity", not complete parity, and all five are Experimental, so they can change in a minor release.

What they do: you change imports, and your components keep their old shape on Pyreon's runtime. With React compat, `useState` returns a value, the component body re-runs on a state change, and `useEffect`, `useMemo` and `useCallback` honour their dependency arrays, including stale-closure behaviour. A scaffold can start in this mode with `npm create @pyreon/zero@latest -- --compat react` (also `vue`, `solid` or `preact`).

What they do not do, from the compat pages for [React](https://pyreon.dev/docs/react-compat) and [Vue](https://pyreon.dev/docs/vue-compat):

- **Libraries that depend on React internals** (the reconciler, fibers, their own renderers) do not work. Many that use React's public API do: zustand, SWR, React Hook Form and React Flow were tried, and the React page lists the results.
- **Concurrent features** (`useTransition`, `useDeferredValue`, `startTransition`) do not put off work. It runs at once.
- **In Vue, Solid and Svelte mode, a render of the parent makes the DOM of its children again.** In Vue mode the state of the child starts over too, so state that must survive goes up a level or into a store.

Since version 0.60, class components run, and in React and Preact mode a child keeps its state when its parent renders again.

The Vue layer has no single-file-component templates, plugins or directives: templates become JSX. The Solid layer re-runs a whole component on a signal change, a coarser update than Solid's own.

So treat a compat layer as a bridge, not a destination. It lets you switch the runtime first and rewrite components to native signals one file at a time. Pyreon components can sit inside a compat app: those from `@pyreon/*` packages work as they are, and one of your own that makes signals or a form is marked with `nativeCompat()`, so that its body runs once.

## Sequence the work

1. **Build the seam and a parity test first.** One end-to-end test per migrated screen that runs against both stacks: same URL, same assertions. A slice is done when the test passes on the new stack.
2. **Migrate a leaf.** Pick a screen with few dependencies, decent test coverage and moderate traffic. It proves the seam, the build and the deploy without betting the checkout.
3. **Set the intake rule.** From the week the seam works, new features are built in the new stack. Without this rule the old codebase keeps growing and the migration never ends.
4. **Move shared foundations early.** Auth, the API client, the design tokens. Every later slice gets cheaper.
5. **Migrate by value, not by alphabet.** Next, take the screens where you expect the gain you wrote down, so it shows early.
6. **Rewrite compat code last, and by heat.** Files that change often are worth converting to native signals; files nobody touches can stay on compat until the end.

For React code, the `migrate_react` tool in `@pyreon/mcp` converts a file in one pass and reports what still needs a manual fix. Treat its output as a first draft for review, like any automated rewrite.

## Measure progress

Pick metrics the team cannot argue with, and put them on one dashboard:

- **Share of routes served by the new stack** (from the proxy or router config).
- **Files importing the old framework**, counted with a grep in CI. This number only goes down.
- **Files importing a compat package.** The remaining bridge.
- **Escaped defects per migrated route**, compared with the same routes before.
- **Feature throughput**, the number you promised would not drop.

If throughput drops for more than a sprint or two, the migration is costing more than planned. Slow it down rather than freezing features.

## Plan the rollback

Every slice needs a way back that takes minutes: a per-route switch at the proxy, a flag around a mounted region. Keep the old implementation of a migrated screen until the new one has been in production through at least one release cycle, then delete it in its own change.

## The one-page plan

1. Write the stop condition: the gain you expect, and how you will measure it.
2. Pick the seam: route, region, component, or a mix.
3. Write the parity tests for the first three screens.
4. Migrate one leaf and ship it behind a switch.
5. Turn on the intake rule.
6. Move auth, API client and tokens.
7. Track the five metrics weekly.
8. Delete old code only after a release cycle in production.

Pyreon is pre-1.0, so a minor release can break an API; it has a single maintainer; and its compat layers are experimental. Read their pages for the APIs you depend on before you plan around them. To try the bridge on a real screen, scaffold with `npm create @pyreon/zero@latest -- --compat react` and port one component. If something you need is missing from a compat layer, [open an issue](https://github.com/pyreon/pyreon/issues).
