---
title: "Give your AI assistant your real API: llms.txt, MCP and a reference that cannot drift"
description: "How to generate llms.txt and an API reference from one source of truth, serve it to assistants over MCP, and fail CI when a copy drifts. For any project."
date: 2026-12-21
slug: llms-txt-mcp-and-generated-api-references
tags: [ai, mcp, documentation, devtools]
cover: /blog/covers/llms-txt-mcp-and-generated-api-references.png
---

An AI assistant writes code against its memory of your API. For a popular library that memory is roughly right and roughly a year old. For an internal SDK or a young framework it is mostly invented. You cannot retrain the model, but you can hand it the real API at the moment it works.

There are three common ways to do that: an `llms.txt` file, an MCP server, and a generated API reference. This post is a how-to for any project: what each one is for, how to produce all three from one source, and how to make CI fail the day any of them disagrees with the code. Pyreon's pipeline is the worked example, because it does exactly this for 67 packages.

## What each mechanism is for

| | What it is | Who reads it | Best for |
| --- | --- | --- | --- |
| **`llms.txt`** | A Markdown index at a known URL, in the [llmstxt.org](https://llmstxt.org/) shape: a title, a one-paragraph summary, sections of links | Any assistant that can fetch a URL, or a person pasting it into a chat | A first orientation; the five rules newcomers break |
| **`llms-full.txt`** | The same content inlined: signatures, examples, common mistakes | Assistants with a large context window | One-shot context for a whole library |
| **MCP server** | A process the assistant calls with a question (`get_api('query', 'useQuery')`) and gets text back | Agents in editors and terminals that speak the Model Context Protocol | Precise lookups and checks while working, without loading everything |
| **Generated reference pages** | Your docs site's API section | People and search engines | Everything else |

They are not alternatives. `llms.txt` costs nothing to serve and works everywhere. MCP answers the question the assistant has right now instead of everything at once. The reference serves humans. The real work is keeping all of them true.

## Step 1: one source of truth per package

Write the API description once, as data, next to the code. In Pyreon every package with a runtime API has a `src/manifest.ts`. An abridged entry from `@pyreon/storage`:

```ts
import { defineManifest } from '@pyreon/manifest'

export default defineManifest({
  name: '@pyreon/storage',
  title: 'Reactive Storage',
  tagline: 'Reactive client-side storage — localStorage, sessionStorage, cookies, IndexedDB',
  // …
  api: [
    {
      name: 'useStorage',
      kind: 'hook',
      signature:
        '<T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T>',
      summary: 'Create a reactive signal backed by localStorage. …',
      example: `const theme = useStorage('theme', 'light')
theme()           // 'light'
theme.set('dark') // persists + cross-tab sync`,
      mistakes: [
        'Expecting cross-tab sync with `useSessionStorage` — only `useStorage` (localStorage) fires storage events across tabs',
        // …
      ],
      seeAlso: ['useSessionStorage', 'useCookie', 'useIndexedDB', 'createStorage'],
    },
  ],
})
```

Three fields matter most for assistants:

- **`example`**: a short, correct usage. Models copy examples more faithfully than they follow prose.
- **`mistakes`**: the errors people and models make with this API, each with its consequence. This is the field that turns a reference into a correction.
- **Version fields**: Pyreon's entries can carry `since` and a `deprecated` block with the replacement and the version it will be removed in, so an assistant can tell current API from remembered API.

Typing the manifest (`defineManifest`) means a missing field or a misspelt kind fails the type check before anything is generated.

## Step 2: generate every copy from it

One script renders the manifests into every output. Pyreon's `scripts/gen-docs.ts` writes:

- one bullet per package into `llms.txt`;
- a full section per package into `llms-full.txt`;
- the API database the MCP server reads, `packages/tools/mcp/src/api-reference.ts`;
- the reference pages of the docs site, through a second generator.

Two design choices make generated and hand-written text coexist:

- **Marker regions.** Generated text sits only where the generator owns it: between markers such as `// <gen-docs:api-reference:start @pyreon/reactivity>` in the MCP database, or on the one bullet line per package in `llms.txt`. The generator replaces only that. The hand-written summary at the top of `llms.txt` stays hand-written.
- **A missing target is an error.** If a manifest has no bullet in `llms.txt` to replace, the generator reports it instead of skipping it. A silent no-op is how a package disappears from the index.

The rule that goes with it: never hand-edit a generated line. The next run reverts it.

## Step 3: serve it over MCP

An MCP server for documentation can be small. It runs locally over stdio, reads the generated database, and needs no network access and no model. Pyreon's `get_api` tool is a lookup with a helpful miss:

```ts
server.tool(
  'get_api',
  { package: z.string(), symbol: z.string() },
  async ({ package: pkg, symbol }) => {
    const entry = API_REFERENCE[`${pkg}/${symbol}`]
    if (!entry) {
      // returns up to five similar keys: "Did you mean one of these?"
    }
    // returns the signature, the example, notes and common mistakes as Markdown
  },
)
```

(Abridged from `packages/tools/mcp/src/index.ts`.) Start with three tools: look up a symbol, list what exists, and read the changelog between two versions. Add a `validate` tool once you have detectors for common mistakes. Pyreon's server has 24 tools today, but the lookup is where to begin.

Register it in the project so every contributor's assistant finds it: a `.mcp.json` at the repository root for Claude Code, `.cursor/mcp.json` for Cursor, `.vscode/mcp.json` for VS Code.

Serve `llms.txt` next to your docs as well. Pyreon's is at [pyreon.dev/llms.txt](https://pyreon.dev/llms.txt), generated from the same manifests.

## Step 4: make drift fail CI

Generation alone does not stop drift; it moves it. Someone edits a generated file, forgets to rerun the generator, or changes code without touching the manifest. Each of these needs a check that fails. Pyreon runs these in its required `Fast Gates` job, and the shape works anywhere:

| Check | What it fails on |
| --- | --- |
| `gen-docs --check` | any generated file that differs from a fresh run; it prints the diff |
| `check-mcp-docs` | a tool the server registers is missing from its manifest or the reverse, or a manifest tool has no section on the docs page |
| `check-manifest-examples` | a manifest example that no longer type-checks against the package's real exports |
| `check-doc-claims` | a number written in prose ("34 hooks") that no longer matches the code |
| `check-manifest-since` | a `since` version the package was never published at |

The examples check deserves a sentence of its own. A wrong example in a reference an assistant reads is worse than stale prose: it teaches broken code to every assistant that reads it. Type-checking examples against the shipped API is the check with the best return.

One more, for density rather than correctness: `check-manifest-depth` records, per package, how many API entries and how many entries with listed mistakes it has reached, and fails if a change drops below that floor. It is a ratchet, so it never imposes a target nobody agreed to.

## When each one helps, and where it stops

- **`llms.txt`** helps any assistant, with no setup, and does nothing if the assistant never fetches it.
- **MCP** gives precise answers, but only an assistant that calls the tool gets them. Whether it calls it depends on the client and the instructions, so mention the tools in your agent instruction file.
- **Generated references** are only as good as the manifest prose. CI can check that copies agree and that examples compile. It cannot check that every sentence is true; that is review.

## Your checklist

1. Put a typed manifest next to each package, with `example` and `mistakes` filled in.
2. Write one generator for `llms.txt`, `llms-full.txt`, the MCP database and the reference pages, using marker regions.
3. Make a missing target an error.
4. Ship a small stdio MCP server with lookup, list and changelog tools; register it in the repository.
5. In CI: regenerate and diff, compare tool lists in both directions, type-check examples, check prose numbers.
6. Never hand-edit generated lines.

Pyreon's version of each step is public in [the repository](https://github.com/pyreon/pyreon): the manifests under each package's `src/`, the generators in `scripts/`, and the server in `packages/tools/mcp`. To see the result from the assistant's side, read the [MCP docs](https://pyreon.dev/docs/mcp) or point an assistant at [`llms.txt`](https://pyreon.dev/llms.txt).
