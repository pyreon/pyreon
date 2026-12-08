---
title: "Why AI-written UI code fails in the same few ways, and how to catch each at build time"
description: "AI-written UI code fails in four repeatable ways: other frameworks' habits, code that never updates, server-only bugs, stale APIs. The real detectors for each."
date: 2026-12-17
slug: why-ai-written-ui-code-fails
tags: [ai, linting, typescript, javascript]
cover: /blog/covers/why-ai-written-ui-code-fails.png
---

Review enough UI code written by AI assistants and a pattern shows up: the mistakes are not random. They fall into a handful of classes, and each class has a shape a static check can recognise. That is good news, because a class can be gated at build time, and a gate does not depend on the model remembering anything.

Here are the four classes we see, with the detectors Pyreon ships for each. Every code and message below is the tool's real output, read from the source and re-run for this post. The method at the end applies to any framework.

## Class 1: habits from the framework the model saw most

A model writes the framework it was trained on most, with your imports on top. Ask for a filtered list and you get this:

```tsx
import { useState, useEffect, useMemo } from 'react'
import { For } from '@pyreon/core'

export function Todos(props: { items: { id: string; text: string }[] }) {
  const [filter, setFilter] = useState('')
  const visible = useMemo(() => props.items.filter((t) => t.text.includes(filter)), [props.items, filter])
  useEffect(() => { document.title = filter }, [filter])
  return (
    <div className="todos">
      <input value={filter} onChange={(e) => setFilter(e.target.value)} />
      <For each={visible} key={(t) => t.id}>{(t) => <li>{t.text}</li>}</For>
    </div>
  )
}
```

The MCP `validate` tool returns seven findings. Three of them, verbatim:

```text
2. **use-state** (line 5, column 31)
   useState is a React API. In Pyreon, use signal(). Read: filter(), Write: filter.set(x)

4. **use-effect-deps** (line 7, column 3)
   useEffect with dependency array. In Pyreon, effect() auto-tracks dependencies — no array needed.

7. **for-with-key** (line 11, column 27)
   `key` on <For> is reserved by JSX for VNode reconciliation and is extracted before the prop
   reaches the runtime. In Pyreon, use `by` for list identity.
```

The others are `react-import`, `use-memo`, `class-name-prop` and `on-change-input`. All seven are marked auto-fixable, and that is typical of this class: a habit is a one-to-one translation, so a tool can apply it.

The same class covers habits from other libraries. `dot-value-signal` catches a Vue-style `x.value = …` write. `query-options-as-function` catches TanStack's object-literal options passed to `useQuery`, where Pyreon takes a function so the query key can read signals:

```text
`useQuery` takes options as a FUNCTION so `queryKey` can read signals and refetch reactively —
an object literal is captured once and never reacts. Wrap it: `useQuery(() => (...))`.
```

## Class 2: code that compiles, renders once and never updates

This is the expensive class. Nothing fails. The page renders correctly on first load and then ignores every change. In a signals framework, it comes from reading a reactive value once, at setup, instead of inside something that re-runs.

```tsx
import { signal, computed } from '@pyreon/reactivity'

export function Profile(props: { userId: string; loading: boolean }) {
  const page = signal(1)
  const local = { ...props }
  if (props.loading) return <p>Loading…</p>
  const width = computed(() => page() * 10)
  const style = `width: ${width}px`
  return <div style={style}>{local.userId}</div>
}
```

Three findings, each naming the cause:

```text
props-object-copy
   `{ ...props }` copies each prop's CURRENT value. A reactive prop arrives as a getter
   (`<C x={sig()} />`), and the copy keeps the value it read at setup, so it never updates.
   Use `mergeProps(props, { … })` to add or default props, or `splitProps(props, ['a', 'b'])`
   to carve out a group — both keep the getters.

props-early-return-conditional
   Pyreon components run ONCE — this early return reads `props.loading` exactly once, at mount.
   … Move the branch into the render: `<Show when={() => props.loading} fallback={<Content/>}>…</Show>`

accessor-uncalled-in-template
   `width` is a reactive accessor — a FUNCTION. Interpolating it UNCALLED into a template literal
   stringifies the function SOURCE, so the output … silently renders `() => …` instead of the value.
```

Its relatives: `props-destructured` (destructuring props in the signature), `static-early-return-conditional` (an early return on a signal), `signal-write-as-call` (`count(5)`, which reads and does nothing), and `for-stale-item-field` (a keyed list row that reads a field which the code replaces under the same key, so the web keeps the first value).

Apart from `signal-write-as-call`, whose fix (`count.set(5)`) cannot change intent, none of these is auto-fixable, and that is deliberate. The fix depends on intent: should the branch be reactive, or does the prop never change? The detector explains, and the agent or the human decides. Where the value is known to be constant, `// pyreon-lint-ignore <code>` silences one line, with the reason visible in review.

## Class 3: code that works locally and fails on a server

An assistant tests in one browser tab. Some bugs only exist with many users on one server process, or between the server render and the client. `@pyreon/lint` carries rules for these, and their messages explain why a local run hides them:

```text
pyreon/no-module-mutable-in-handler
  `currentUser` is a module-level binding, so it is shared by every concurrent request — request B
  overwrites it between request A's write and A's read, and A finishes using B's data. … it needs
  concurrency to reproduce so it will not show up locally.

pyreon/no-secret-in-shared-module
  `process.env.STRIPE_KEY` is read from a file that also runs on the client. Nothing fails: the
  bundler inlines whatever the value was at build time, and it ships to every browser that loads the page.

pyreon/no-unstable-render-id
  Random value in `id` — the server and the client generate DIFFERENT ids, so the association
  breaks at hydration (and the mismatch is invisible: the markup is identical, only the value differs).
```

(Abridged; the variable names come from the code being checked.) The compiler detectors add `raw-add-event-listener`, a listener added in a component body that leaks on unmount, with `useEventListener` as the fix.

## Class 4: stale APIs

A model remembers the API as it was when it was trained. In a 0.x framework, where a minor release may break an API, that memory goes stale fast. There is no general static detector for "this was correct two versions ago". What catches it:

- **The type checker.** Most stale calls are type errors. Keep `tsc` in the gate; the detectors above read syntax only.
- **A reference that carries versions.** Entries in Pyreon's API reference can carry the version they were added in and, when deprecated, the replacement and the removal version, and the MCP `get_changelog` tool lets an assistant read what changed between your installed version and the latest.
- **Codemods for mechanical breaks.** `pyreon upgrade` ships one when a migration is mechanical.

## What makes a detector useful to an agent

A lint message written for a human expert ("invalid usage") is nearly useless to an agent. The detectors above share a shape you can copy:

1. **A stable code** (`props-object-copy`), so a suppression, a test and a docs entry can all refer to it.
2. **The location and the offending text**, quoted.
3. **The mechanism**, in one or two sentences: why this breaks, in terms of what the framework does.
4. **A concrete replacement**, not "consider refactoring".
5. **An auto-fixable flag**, true only when the fix cannot change intent.
6. **A per-line escape** whose reason is visible in review.

Pyreon has 24 such detector codes for misuse of Pyreon and 19 for React habits, plus 144 lint rules in 26 categories. The detector codes run through the MCP `validate` tool when the assistant asks and through `pyreon check` in a hook or CI step (it exits non-zero on any finding); the lint rules run through `pyreon lint` and in the editor through the lint language server. For a full walkthrough of one assistant-written component through each tool, including the bug none of them caught, read [Your AI assistant wrote six bugs](https://pyreon.dev/blog/a-framework-your-ai-assistant-cant-misuse).

The limits are real: the detectors read syntax, not types, and do not follow data across files. A signal read inside an ordinary function call, whose result reaches the template later, passes all of them. Tests still matter.

## Do this for your own stack

1. Collect the review comments on the last fifty agent-written pull requests.
2. Group them by mistake, not by file. Expect three or four groups to cover most of them.
3. For each group, write a lint rule with a code, the mechanism and a concrete fix, in the shape above.
4. Run the rules in CI with a non-zero exit, so the gate holds whether or not the assistant calls a tool.
5. Put the three most common groups, with one example each, in your agent instruction file.

Repeat each quarter. The groups change as models and your codebase change; the method does not. To see these detectors on your own code, start a project with `npm create @pyreon/zero@latest` and run `pyreon check`.
