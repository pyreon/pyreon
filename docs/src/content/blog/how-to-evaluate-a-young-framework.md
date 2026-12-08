---
title: "How to evaluate a young framework before you bet a product on it"
description: "A due-diligence checklist for any open-source framework: where to find each signal in the repo, what a red flag looks like, and one 0.x framework scored on it."
date: 2026-12-15
slug: how-to-evaluate-a-young-framework
tags: [cto, engineering-management, open-source, due-diligence]
cover: /blog/covers/how-to-evaluate-a-young-framework.png
---

A young framework can be the right call. It can also be the reason a product rewrites its frontend in two years. The difference is rarely visible in a demo; it is visible in the repository, if you know where to look.

Here are eight signals, where to find each one in any open-source repo, and what a red flag looks like. After each, Pyreon's own answer, weak ones included, so you can see the checklist applied to a real 0.x project.

## 1. Release rhythm

**Where to look:** the package registry's publish history (`npm view <package> time`), the GitHub releases page, the changelog.

**Red flags:** long silences followed by a giant release; releases with no notes; many packages published at different versions so nobody knows which combination was tested.

**Pyreon:** every `@pyreon/*` package ships at one version, as one fixed group. Recent minors reached npm on 13 October, 24 November and 1 December 2026. `pyreon info` reports version skew in an app and `pyreon upgrade` aligns it.

## 2. Breaking-change policy

**Where to look:** a stability or versioning page, `CONTRIBUTING`, how the changelog marks breaking changes, whether migrations come with tooling.

**Red flags:** "we follow semver" with no statement about pre-1.0; breaking changes discovered from issues instead of the changelog; no deprecation period.

**Pyreon:** before 1.0, a breaking change is a minor bump, and the [stability page](https://pyreon.dev/docs/stability-and-direction) says so. That is the honest cost of 0.x: expect to read the changelog on every minor. Where a migration is mechanical, it ships as a `pyreon upgrade` codemod. Each package declares a tier in its `package.json`: of 86 published packages, 56 are Stable and 30 Experimental, and a gate stops a Stable package from depending on an Experimental one. From 1.0, Stable packages break only in a major, and a deprecated API keeps working until the next major at the earliest.

## 3. Tests and CI gates

**Where to look:** `.github/workflows`, the branch protection's required checks (visible on any merged pull request), the state of the default branch's latest runs.

**Red flags:** CI that runs but is not required; a default branch that is red more often than green; tests only in a simulated environment for code that runs in browsers or on devices.

**Pyreon:** required checks include real-browser tests and, for native changes, a build and UI tests on an iOS Simulator and an Android emulator. Docs, `llms.txt` and the generated API reference are regenerated and compared in CI, so they cannot quietly describe an older API. A good test of any project is how it talks about a failure: our post on [the query cache that could leak one visitor's data to another](https://pyreon.dev/blog/one-visitors-data-must-never-reach-another) shows the bug, the fix and what is still open.

## 4. Security handling

**Where to look:** `SECURITY.md`; whether private vulnerability reporting is enabled; which versions receive fixes; how dependency advisories are handled.

**Red flags:** no `SECURITY.md`; "email us" with no stated scope; fixes backported nowhere and documented nowhere.

**Pyreon:** [SECURITY.md](https://github.com/pyreon/pyreon/blob/main/SECURITY.md) asks for private reports through GitHub security advisories and states targets, labelled as targets for a small team and not guarantees: acknowledgement within 48 hours, an assessment within 7 days, a fix or mitigation plan for a critical or high issue within 30 days of it. Fixes go to the latest minor; older 0.x minors are told to upgrade. There has been no external security audit, and we do not claim one.

## 5. Documentation

**Where to look:** whether every exported API has a reference entry, whether examples run, whether the docs say what is experimental.

**Red flags:** a reference that lags the code; examples that do not compile; no page that admits a limitation.

**Pyreon:** the docs site has 254 pages. API references, `llms.txt` and the AI assistant reference are generated from a manifest in each package, and manifest examples are type-checked against the live package types. There is a page comparing the native targets with Expo, Flutter and Kotlin Multiplatform, including where Pyreon is behind.

## 6. Bus factor

**Where to look:** `git shortlog -sn --no-merges` on the default branch; who reviews and merges; how much knowledge lives only in someone's head.

**Red flags:** one person, no written process, and nothing that would let a newcomer or a fork continue.

**Pyreon:** this is the weakest line, and we state it plainly. Pyreon has a single maintainer; every non-bot commit on `main` is his. What reduces the risk: an MIT license, the whole history public, and an unusually written-down process. The rules every contributor follows are in [AGENTS.md](https://github.com/pyreon/pyreon/blob/main/AGENTS.md) and `.agents/`, the rules require every regression test to be shown failing with its fix reverted, and 15 required CI checks are the gate rather than anyone's memory. It reduces the risk; it does not remove it. Price it in.

## 7. Exit cost

**Where to look:** how much of your code would be framework-specific; whether the framework's output is standard (HTML, standard JSX, platform code); whether there is a path in and out.

**Red flags:** a proprietary file format, a build step you cannot reproduce, or code that only runs inside the framework's own runtime.

**Pyreon:** components are TypeScript and standard JSX with `class` and `for`; the state model is signals, a pattern several frameworks share. The native output is ordinary SwiftUI and Compose source, and the Swift and Kotlin runtime packages ship as source. The way in is compat layers for React, Preact, Vue, Solid and Svelte, which are Experimental. Leaving would still mean rewriting components; it would not mean decoding a black box.

## 8. Published limits

**Where to look:** a "known limitations" page, closed issues labelled as bugs, benchmark methodology, retracted claims.

**Red flags:** every comparison is a win; no issue is ever labelled a bug; numbers without a way to reproduce them.

**Pyreon:** the benchmark record lists where Pyreon loses and the claims we withdrew, with the commands to reproduce the runs. The native side is labelled experimental, with a matrix of what is proven on a device.

## Scoring it for your context

Do not average the eight. Weigh them against what you are building:

| You are building | Signals that must be green | Signals you can accept amber |
| --- | --- | --- |
| A prototype or internal tool | 1, 5 | 2, 6, 7 |
| A customer product with a small team | 2, 3, 4, 7 | 1, 8 |
| A regulated or long-lived product | all eight, 6 above all | none |

Pyreon, scored without favours: rhythm, CI, docs and published limits are strong; breaking changes are expected before 1.0; bus factor is the risk you are taking on. That makes it a reasonable bet for a new product with a team that reads changelogs and wants web and native from one source, and the wrong bet where a single-maintainer dependency is unacceptable by policy.

Run the checklist on whatever you are evaluating, including us. Start in the repo at [github.com/pyreon/pyreon](https://github.com/pyreon/pyreon), and follow the [releases](https://github.com/pyreon/pyreon/releases) to watch the rhythm for yourself.
