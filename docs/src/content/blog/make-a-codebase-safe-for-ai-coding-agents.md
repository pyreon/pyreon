---
title: "How to make a codebase safe for AI coding agents: a practical setup"
description: "A short instruction file, guides loaded on demand, hooks that block known mistakes, bisect-verified tests and CI as the backstop: an agent setup for any repo."
date: 2026-12-13
slug: make-a-codebase-safe-for-ai-coding-agents
tags: [ai, agents, devtools, engineering-management]
cover: /blog/covers/make-a-codebase-safe-for-ai-coding-agents.png
---

An AI coding agent in your repository is a fast new contributor with no memory of last week. It reads what you give it, does what it was told, and repeats every mistake nobody wrote down. Making a codebase safe for it is mostly not about the model. It is about where your rules live and which of them are enforced.

This is the setup we use in the Pyreon repository. Every file mentioned is public, so you can read the real thing. None of it is specific to our framework; it works for any project and any agent that reads repository files.

## 1. One short instruction file that every agent reads

Agents from different vendors look for different files: `AGENTS.md`, `CLAUDE.md`, `.cursor/rules`, `.github/copilot-instructions.md`. Pick one canonical file and make the others point at it. Our [`CLAUDE.md`](https://github.com/pyreon/pyreon/blob/main/CLAUDE.md) is one import line, `@AGENTS.md`, plus a few lines that apply only to Claude Code. Two copies of the same rules drift within a month.

Keep the canonical file short. Ours, [`AGENTS.md`](https://github.com/pyreon/pyreon/blob/main/AGENTS.md), is 164 lines, and it holds only what applies to almost every change:

- **Commands**: install, test one package, lint, typecheck, the cheap pre-push gate. An agent that guesses `npm test` in a repo that uses another runner wastes a turn and sometimes your CI.
- **The rules nobody may break**: never push to `main`, never merge a pull request, stage files by name, add a changeset.
- **The framework's core contracts** in a few bullets each, because they apply to every edit.
- **A table of where to read more**, with the trigger for each file.

Everything else stays out. Each line in this file costs context in every session, and a long file gets skimmed by agents the same way it gets skimmed by people.

## 2. Situational guides, loaded when the task needs them

Detail belongs in files the agent opens on demand. The trigger is what makes it work. A line like this, in the instruction file's table, tells the agent exactly when to read what:

```text
| Read                            | Before                                              |
| .agents/rules/anti-patterns.md  | touching the compiler, SSR, mount/hydration, or     |
|                                 | adding a module-level cache, stack or registry      |
| .agents/rules/testing.md        | writing or changing tests                           |
| .agents/guides/ci/              | workflows, jobs, required checks, caches            |
```

Our `.agents/` folder holds six rule files and eight area guides. The largest, the anti-pattern catalog, is 1,332 lines: far too big to load every time, and exactly right to search when the task touches its topic. Agents that support skills get thin wrappers in `.claude/skills/` whose descriptions match the task; each one says "read this guide", so the guide stays the single source.

Two habits keep these files useful:

- **Write the rule with its reason and its failure.** "Never cache per-request data at module scope" is ignored. The same rule followed by the incident that produced it, in two sentences, is followed.
- **Update the guide in the same pull request as the code.** A convention that changed in code but not in the guide teaches the agent the old way, with confidence.

## 3. Hooks for the rules that must hold

Some rules cannot depend on the agent remembering them. Our repository wires seven hook scripts in [`.claude/settings.json`](https://github.com/pyreon/pyreon/blob/main/.claude/settings.json): four guards run before every shell command, one runs the linter after every file edit, one injects context when a session starts, and one checks for a missing changeset when the agent stops.

```json
"PreToolUse": [
  {
    "matcher": "Bash",
    "hooks": [
      { "type": "command", "command": "bash ${CLAUDE_PROJECT_DIR}/.claude/scripts/guard-main-push.sh", "timeout": 5 },
      { "type": "command", "command": "bash ${CLAUDE_PROJECT_DIR}/.claude/scripts/guard-shell-substitution.sh", "timeout": 5 }
    ]
  }
]
```

(Two of the four guards shown.)

Each guard exists because the written rule was not enough. The comment at the top of our attribution guard says it best: a mid-session instruction told the agent to break a rule our instruction files state twice, and the rule held only because the agent happened to weigh the project file higher. "A rule that must hold against an instruction telling you to break it cannot live only in an instruction." So it is a script now.

What we learned writing them:

- **Block narrowly.** The backtick guard fires only when a backtick sits inside a double-quoted message argument, where the shell silently runs it as a command. A broad guard gets bypassed; a precise one gets respected.
- **Judge the effect, not the shape.** The push guard decides by where a push writes, not by which branch is checked out, because `git push origin HEAD:main` from a feature branch writes to `main`.
- **Say how to fix it.** A blocked command that returns "[Pyreon] Direct push to main is not allowed. Use a feature branch + PR." gets corrected in the same turn.
- **Helpers fail open.** The post-edit lint hook only informs, and any error in it lets the edit through. Guards are the opposite: they exist to block.
- **Never loop.** Our stop hook nudges about a missing changeset at most once per session; a stop hook that always objects can keep an agent running forever.

Back the hooks with the agent's permission list. Ours denies `gh pr merge`, force pushes, `git reset --hard`, `git clean` and `rm -rf` outright.

## 4. Review and bisect discipline

An agent writes a regression test that passes. Did it test the bug, or did it test the code it wrote a minute ago? You cannot tell from a green run.

So every fix in our repository is bisect-verified, and the pull request says so:

1. Save the fix.
2. Revert it.
3. Run the test and confirm it fails with the expected error.
4. Restore the fix.
5. Run the test and confirm it passes.

If step 3 passes, the test proves nothing. Ask for the failing output in the pull request description. It is the cheapest review evidence you can require from any contributor, human or not.

Two more rules carry most of the review load:

- **Agents open pull requests; people merge them.** A human decides what lands, every time.
- **Lead a report with what is not done and what was not verified.** An agent's summary tends to read as complete. Requiring the gaps first changes what the reviewer looks at.

## 5. CI as the backstop

Local checks are for speed; CI is the gate. Our pre-push hook runs the cheap gates and the tests of the packages a push touches, under a time cap. When it hits the cap it lists what it skipped and lets the push through, because CI runs all of it as required checks. Nothing merges without them.

Gate the things agents get wrong in ways a reviewer misses:

- **Generated files**: regenerate in CI and fail on any difference, so nobody hand-edits output.
- **Counts and claims in docs**: a script compares numbers written in prose with the code they describe.
- **Ratchets** for lint and leak findings: an existing finding is tolerated, a new one fails.
- **Changesets**: a source change in a published package without one fails.

And watch the gates themselves. A gate that is always red, flaky or unable to fail is worse than none, because everyone learns to ignore it.

## Your Monday checklist

1. Create one canonical instruction file under 200 lines; make the vendor files import it or point to it.
2. Add a "read this before that" table and move detail into on-demand guides.
3. Write down your three most expensive past mistakes, each with its reason.
4. Turn the rules that must never break into hooks and permission denials.
5. Require bisect evidence in every fix pull request.
6. Keep merging a human decision.
7. Make CI the gate for generated files, claims and new lint findings.

All of these files are in the open in [the Pyreon repository](https://github.com/pyreon/pyreon): copy what fits. And if your agent setup catches a class of mistake ours does not, [open an issue](https://github.com/pyreon/pyreon/issues) and tell us.
