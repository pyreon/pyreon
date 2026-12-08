---
title: "Keeping a 0.x framework's dependencies clean"
description: "Our main branch went red while every pull request stayed green: a high-severity advisory had landed in a lockfile most people would never look at. How it happened, the three pull requests that took Pyreon to zero open Dependabot alerts, what we left in place on purpose and why, and a practice you can copy into any repository."
date: 2026-12-16
slug: keeping-a-0x-frameworks-dependencies-clean
tags: [javascript, security, devops, opensource]
cover: /blog/covers/keeping-a-0x-frameworks-dependencies-clean.png
---

In early December, Pyreon's `main` branch was red after every merge, and every pull request was green. Nothing in our code had changed. A security advisory had been published against a package in a lockfile that ships nothing to anyone, and our CI was built, on purpose, to treat that differently on a pull request and on `main`.

On 7 December we closed the last of it. That evening the repository had **zero open Dependabot alerts**. Here is how we got there, what we chose to leave in place and why, and the practice we would hand to any team maintaining a project with a lot of moving parts.

## A lockfile inside a folder inside `scripts/`

Pyreon tests its server builds against the real Cloudflare Workers runtime. For that, CI installs a pinned copy of `wrangler` from its own small project, `scripts/verify-modes-tools/`, with its own `package-lock.json`. Nothing published depends on it. It exists so that a CI job is reproducible.

Then the GitHub Advisory Database published [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), a high-severity advisory against `ws` 8.0.0 to 8.22.2 (memory exhaustion through automatic pong responses). That lockfile held `ws` 8.21.0, pulled in through miniflare.

The CI step that installs this toolchain audits it, and here is the rule it follows:

```bash
if ! npm audit --prefix "$RUNNER_TEMP/wrangler" --audit-level=high; then
  if [ "$GITHUB_EVENT_NAME" = "pull_request" ] && \
     git diff --quiet "$CI_BASE" HEAD -- scripts/verify-modes-tools/package-lock.json; then
    echo "::warning::High-severity advisory in the pinned wrangler toolchain lock, pre-existing on the base — not blocking this PR."
  else
    exit 1
  fi
fi
```

On a pull request that does not touch the lock, a pre-existing advisory is a warning. On a push to `main` it fails the job. So every pull request passed, and every merge turned `main` red. Our red-branch alarm opened an issue for it ([#4988](https://github.com/pyreon/pyreon/issues/4988)), as it is meant to.

## Why the rule is shaped like that

It looks odd until you have lived the alternative. We used to run a bare `bun audit --audit-level=high` on every pull request. The advisory database changes on its own schedule, so the morning two advisories were published against dependencies already in our lockfile, every open pull request turned red at once, documentation-only ones included. That check was required, so nothing could merge until someone landed a lockfile bump, and `main` went four days without a merge, from 29 October to 2 November 2026.

A pull request cannot be responsible for the state of the world. It can be responsible for not making the lockfile worse. So today:

- **On a pull request**, an advisory that is in its lockfile and not in the base's fails it: the pull request introduced it. An advisory present in both is a warning.
- **On `main` and in a release**, every known high advisory fails. `main` must not ship one.

The cost of that design is exactly what we saw: the alarm rings on `main`, not on the pull request. That is the right place for it, as long as someone answers it.

## The fix: pin the one package, not the toolchain

[#5024](https://github.com/pyreon/pyreon/pull/5024) added one line to the toolchain's `package.json`, next to an override that was already there:

```json
"overrides": {
  "sharp": "0.35.5",
  "ws": "8.23.1"
}
```

The only change in the lockfile was `ws` 8.21.0 to 8.23.1. Wrangler stayed at the version CI had been tested with. We checked the result the way CI checks it: a clean `npm ci`, `npm audit --audit-level=high` reporting zero vulnerabilities (it had reported three high ones), and `wrangler --version` unchanged. Upgrading wrangler itself would have been a bigger change than the problem asked for.

## Then the release build went red too

The same week, a high advisory against `dompurify` turned `Release Build` red on `main`. `dompurify` reached us through `monaco-editor`, a development dependency used only by a bundle benchmark of `@pyreon/code`. No published Pyreon package depends on it.

[#5030](https://github.com/pyreon/pyreon/pull/5030) cleared it and everything else open at the time. For every advisory, the pull request records three things: where it lives, how it was fixed, and whether anyone who installs Pyreon is exposed. A few rows:

| Package | Where | Fix | Exposure for Pyreon users |
| --- | --- | --- | --- |
| dompurify | root lockfile, via a benchmark's dev dependency | override to `^3.5.1` | none: no published package depends on it |
| vue-i18n | dev dependency, a benchmark rival | exact pin bumped | none: never shipped |
| @hono/node-server | root lockfile, via the MCP SDK | moved inside the SDK's own range | none in practice: `@pyreon/mcp` uses the stdio transport only |
| tar, cross-spawn, minimatch, glob, ws and others | the lockfile of a rival framework's app in our full-stack benchmark | overrides and in-range updates | none: not published |

That closed the open Dependabot alerts, and `bun audit` on the root lockfile went from eight advisories (one high, seven moderate) to one moderate.

## What we left in place, on purpose

Zero open alerts is not the same as zero advisories anywhere, and we would rather say so than let the number say more than it means. Two remain, each with a written reason:

- **`glob` 7.2.3** (moderate). No 7.x release is fixed; the first fix is in 14.x, a different API that both packages using it here would break on. It is reached only through `exceljs`, an optional peer dependency of `@pyreon/document` that users install themselves, and the bug needs an absolute `ignore` pattern plus a working directory containing braces, which none of those callers pass.
- **`zod` 3.25.48** (high), in the lockfile of the Qwik app in our full-stack benchmark. Qwik City pins that exact version, there is no fixed 3.x, and overriding a rival framework's pinned dependency would change the thing being measured. That app never calls a zod validator. Dependabot raises no alert for it; OpenSSF Scorecard still lists it, and we leave that visible.

## Fresh, separately

Security fixes and version freshness went in different pull requests, on purpose. #5030 had to merge fast to turn the release build green. [#5032](https://github.com/pyreon/pyreon/pull/5032) raised the floors of the runtime dependencies our published packages ship with (CodeMirror, TanStack Query, Store and Virtual, Tiptap, Shiki and others), moving every declaration of a dependency together so the whole repository agrees on one range, and testing each package whose dependencies moved.

Its most useful section is the list of what it did **not** move, each with the reason and what would unblock it:

- the bundler behind our declaration builds, because the newer version broke our type declaration build in a trial run;
- Vite, pinned exactly because minor releases have broken this repository before;
- TypeScript 7, because it drops the classic compiler API our compiler, MCP server and workbench use;
- the oxc parser, which must move in lockstep with the Rust crates of our native compiler backend;
- every major version, one pull request each.

The next step, pinning CI and local machines to the same Bun release, is in review.

## The practice, if you want to copy it

1. **Find every lockfile you have.** Not only the root one. `find . -name package-lock.json -not -path '*/node_modules/*'` in our repository lists tool folders, benchmark apps and examples, and each of them is something an advisory can land in.
2. **Gate pull requests on what they introduce; gate `main` on everything.** Compare the pull request's lockfile with its base's. Then make sure a red `main` raises an alarm someone owns.
3. **Fix the narrowest thing.** An override on one transitive package is easier to review, and to undo, than a new version of the tool around it.
4. **Write the exposure column.** For each advisory: where it is, how it is fixed, and who is affected. "A benchmark's dev dependency" and "every user's server" call for different urgency.
5. **Write down what you leave, and why.** An advisory with no fixed release, in code nobody calls, is a decision. Record it next to the fix so the next person does not redo the analysis.
6. **Separate safety from freshness.** The security pull request merges today. The version sweep gets a real review, and a list of what it holds back.

Pyreon is pre-1.0, and a framework that asks you to trust it with your server should be able to show its dependency tree in daylight. The pull requests above are public, tables included. Start a project with `npm create @pyreon/zero@latest`, or follow the [releases](https://github.com/pyreon/pyreon/releases) to see the next sweep land.
