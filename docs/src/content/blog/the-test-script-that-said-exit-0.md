---
title: "29 tests failed. Our script said “exit 0”"
description: "One line in a shell script turned every failed test run into a green one: echo \"$(date) exit $?\". Why bash, zsh and ksh print 0 there while dash prints the real code, four more lines that lose an exit code, and a small wrapper that keeps it."
date: 2026-12-30
slug: the-test-script-that-said-exit-0
tags: [bash, testing, devops, webdev]
cover: /blog/covers/the-test-script-that-said-exit-0.png
---

This is a line from one of our own logs, from the morning of 23 December (we removed the commit hash):

```txt
10:47 zero: exit 0 (8 s)  Test Files 6 failed | 16 passed (22); Tests 29 failed | 1080 passed (1109);
```

Read it twice. 29 tests failed, and the script that ran them reports `exit 0`, the code for "everything is fine".

The test runner did its job. It exited with a proper error code. Our script lost that code one line later, in a place where you would not look, because the line reads exactly like what it should do.

## The line

Here it is, reduced to the part that matters:

```sh
run_the_tests
echo "$(date +%H:%M) exit $?"
```

`$?` is the exit code of the last command. We read this line as "print the time and the exit code of the tests". The shell reads the string from left to right. It meets `$(date +%H:%M)` first and runs `date`. Then it reaches `$?`, and by now the last command is `date`. The date worked, so the line prints 0.

It prints 0 every time, for as long as your clock works.

You can check it in five seconds:

```sh
false; echo "$(date +%H:%M) exit $?"
```

On my machine, `bash` 5.3, `bash` 3.2 (the one macOS ships), `zsh` 5.9 and `ksh` 93u+ print `exit 0`. `dash` prints `exit 1`, the correct answer. `dash` is what `/bin/sh` is on Debian and Ubuntu, so the same line can be right in a script that starts with `#!/bin/sh` and wrong in one that starts with `#!/bin/bash`.

## Other lines that lose the code

Once we knew the shape, we measured its relatives. Each one follows a command that ends with exit code 3:

| What you write | bash prints |
| --- | --- |
| `cmd; echo "$(date +%H:%M) exit $?"` | 0, the code of `date` |
| `cmd \| tail -1; echo "exit $?"` | 0, the code of `tail` |
| `local out=$(cmd); echo "exit $?"` | 0, the code of `local` |
| `if ! cmd; then echo "exit $?"; fi` | 0, the code of the `!` |
| `cmd \|\| echo "$(date +%H:%M) exit $?"` | 0, the code of `date` |
| `cmd; echo "exit $? at $(date +%H:%M)"` | 3, but only because of the order of the words |
| `cmd; r=$?; echo "$(date +%H:%M) exit $r"` | 3 |

The last row is the one to use. The row above it is correct today and breaks when somebody moves the time to the front, which is where a time usually goes in a log.

The pipe to `tail` is the one you have probably written yourself: you want a short log, so you cut the output, and you cut the verdict with it. `set -o pipefail` fixes that one, or `${PIPESTATUS[0]}` in bash.

## Does ShellCheck catch it?

Not by default. ShellCheck 0.11.0 has nothing to say about the date line and exits with 0 itself. It does warn about `local out=$(cmd)` ([SC2155](https://www.shellcheck.net/wiki/SC2155)).

There is an optional check that at least points at the line ([SC2312](https://www.shellcheck.net/wiki/SC2312)). You turn it on in `.shellcheckrc`:

```txt
enable=check-extra-masked-returns
```

It complains that the exit code of `date` gets lost, which is not our problem, but it makes you look at the right place. For a quick look through a repository, this finds the `echo` form of it:

```sh
grep -rnE 'echo "[^"]*\$\([^"]*\$\?' --include='*.sh' .
```

## A wrapper that keeps the code

Most of these lines live in small wrappers: run something, write a log, print one line about it. This one keeps the code and hands it on:

```sh
step() {
  local name=$1 code
  shift
  "$@" > "$name.log" 2>&1
  code=$?
  echo "$(date +%H:%M) $name: exit $code"
  return "$code"
}
```

Two details do the work. `code=$?` is the very next command after the one you care about, with nothing in between. And the function returns the code, so whoever calls `step` can still see that it failed.

## Test it with something that fails

The script was new that morning. In its first two minutes it printed 13 lines, all with `exit 0`, and ten of them were true, because those runs were green. That is what makes a broken check so comfortable: on a good day, it looks the same as a working one.

So give a new check a bad day on purpose, before you trust it:

```sh
step broken false             # 16:13 broken: exit 1
step gone no-such-command     # 16:13 gone: exit 127
```

If those two lines do not show a failure, nothing the script says later means anything.

## What saved us

The false `exit 0` stood right next to the real numbers. The script also copied the runner's own summary into the line, and "29 failed" is hard to overlook. We fixed the script within minutes and went back through all 13 lines: three of them had called a red run green.

Not every reader looks at the whole line. A CI step or a dashboard reads the code, believes it, and reports success in good faith. An AI agent that runs your tests and tells you how it went can do the same.

So print the evidence next to the verdict: the counts, not only the code. When the two disagree, you have found a bug in your checks, and that is the most useful bug of the day.

One more thing. Before publishing this, we ran the `grep` from above over our scripts again. It found the same line once more, in a script written that same afternoon, hours after we had fixed the first one. Both were throwaway helpers; the scripts and workflows in the Pyreon repository itself came back clean. The pattern reads so naturally that knowing about it is not enough. Put the `grep` in your checks.

*We build [Pyreon](https://pyreon.dev), a TypeScript UI framework, in the open, mistakes included. More from the same drawer: [A coverage floor found eight real bugs](https://pyreon.dev/blog/a-coverage-floor-found-eight-real-bugs) and [We caught our own benchmarks lying](https://pyreon.dev/blog/we-keep-retracting-our-benchmark-wins).*
