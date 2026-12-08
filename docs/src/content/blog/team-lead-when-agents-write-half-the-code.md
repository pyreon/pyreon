---
title: "What changes for a team lead when agents write half the code"
description: "Review load, checks that scale, who owns a change, where people stay in the loop, and the framework properties that help: a team lead's guide to coding agents."
date: 2026-12-26
slug: team-lead-when-agents-write-half-the-code
tags: [ai, engineering-management, code-review, cto]
cover: /blog/covers/team-lead-when-agents-write-half-the-code.png
---

When coding agents write a large share of a team's changes, the job of the person leading that team changes more than the job of anyone on it. Writing gets cheaper. Reviewing, deciding and owning do not. The lead's work moves to the parts that stay expensive.

The rules below come from the Pyreon repository, whose agent setup is public, and they are written for a team lead in any stack. There are no productivity numbers in it, because we have not measured any we would stand behind. There are rules you can adopt this week.

## 1. Review load: the bottleneck moves to you

An agent can open more pull requests in a day than a reviewer can read well. If every change gets the same review, quality drops exactly where attention runs out. Three changes help.

**Review by risk, not by author.** Sort incoming changes into three lanes:

- **Mechanical** (renames, dependency bumps inside a range, generated files): review that the gates ran, not the diff.
- **Behavioural** (a bug fix, a new option): review the test first, then the code.
- **Contract** (a public API, a security boundary, a data format, a claim in the docs): a person reads every line, and the design is agreed before the code exists.

**Review the evidence, not the confidence.** Agent summaries read as complete. Require two things in every pull request description: what is *not* done or not verified, listed first, and for a fix, proof that the new test fails without it. Our rule is to revert the fix, run the test, record the failure, restore the fix and run it again. A test that passes against the broken code proves nothing, and only this step tells you which kind you have.

**Ask for fewer, larger pull requests.** Every push to a pull request in our repository starts about 30 CI jobs on a shared pool of runners. Ten small agent PRs in one area cost ten times the CI and ten context switches for the reviewer. Our rule: fixes in one area found in one sitting go into one branch.

## 2. The checks that scale, and the ones that do not

A check scales when it costs the same whether one person or ten agents wrote the change. Those are the checks worth investing in:

- **Deterministic gates that name the fix.** Lint rules and detectors whose message says what is wrong, why, and what to write instead. An agent fixes those in the same turn.
- **Drift checks.** Generated docs, API references and counted claims are regenerated and compared in CI. An agent that edits generated output, or changes code without its docs, fails here.
- **Ratchets.** Existing lint and leak findings are recorded in a baseline; a new one fails. You do not need to clean the codebase before you can stop it getting worse.
- **Required checks, not advisory ones.** An advisory check is read by nobody when the queue is long.

What does not scale: rules that exist only as prose ("be careful with module-level state"), and a human re-reading mechanical changes line by line. Move the first into a gate; stop doing the second.

One rule about the checks themselves: a gate that is always red, flaky or unable to fail is worse than none. Finding one is work of its own, not noise to ignore.

## 3. Ownership: a person owns every merge

When an agent wrote the code, who owns the bug? Make the answer structural:

- **Agents open pull requests; people merge them.** In our repository the agent's permission list denies the merge command outright, and our instruction file says "Never merge a PR" in those words. Merging is a decision someone signs.
- **The instruction files are code.** `AGENTS.md` and the guides it points to are reviewed like any change, kept short, and updated in the same pull request as the convention they describe. Whoever owns them owns how every agent on the team behaves.
- **Rules that must hold are hooks.** A rule an agent must never break should not depend on the agent reading it. Ours block pushes to `main` and a few other known mistakes before the command runs.

## 4. Where people stay in the loop

Some decisions should not be delegated however good the agent is, because they are about what the product should be, not how to write it:

- **API and contract design.** Our rule for complex changes is to propose the approach before coding, and a breaking change needs a discussion first.
- **Security boundaries.** What crosses from server to client, what is stored on a device, which third parties a page contacts.
- **Claims.** Any number in docs, release notes or marketing is checked against its source by a person.
- **What not to build.** An agent will build what it is asked. Deciding that the feature, the abstraction or the dependency should not exist stays human.
- **Release decisions.** When a version ships and what it is called.

## 5. Framework properties that make this easier, or harder

The stack you choose changes how much of the above you can automate. Ask these of any framework:

| Property | Easier when | Harder when |
| --- | --- | --- |
| Errors | they name the cause and the fix | they are generic, or the bug renders without an error |
| Reactivity and data flow | explicit and statically checkable | implicit in conventions an agent must remember |
| Docs for machines | generated from the code and checked in CI | hand-written and drifting |
| API stability | changes are versioned and announced, with codemods | breaking changes arrive unannounced |
| Tooling for agents | a way to look up the real API and validate code while working | the agent's memory is the only reference |

Pyreon is built for the left column: compiler detectors and lint rules with stable codes and named fixes, docs and an MCP reference generated from package manifests and checked in CI, and a `get_changelog` tool for reading what changed between versions. It is also pre-1.0, so APIs still change in minor releases, and an agent's memory of last month's API is a real risk. That is why the changelog tool and the codemods exist.

## A one-page policy to start from

1. Every agent PR description lists what is not done or not verified first.
2. Every fix includes a test, and evidence that the test fails without the fix.
3. Changes are reviewed in three lanes: mechanical, behavioural, contract.
4. Contract changes are designed with a person before any code is written.
5. Agents never merge. The merging person owns the change.
6. Rules that must hold are hooks or required checks, not prose.
7. Instruction files are reviewed like code and stay short.
8. Related fixes go into one pull request.

If you are setting up the repository side of this, [How to make a codebase safe for AI coding agents](https://pyreon.dev/blog/make-a-codebase-safe-for-ai-coding-agents) walks through the files, and [Why AI-written UI code fails in the same few ways](https://pyreon.dev/blog/why-ai-written-ui-code-fails) covers the detectors. To try a framework designed with these checks built in, run `npm create @pyreon/zero@latest`.
