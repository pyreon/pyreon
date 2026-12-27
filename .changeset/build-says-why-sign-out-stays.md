---
"@pyreon/vite-plugin": minor
"@pyreon/zero": minor
---

The build says why the code for signing a user out stays in an app, when it stays only because the build cannot tell whether the app has users. One line in the build log names the file and the reason, for example a script beside the app that loads what it is told to.

`users: false` in the options of `pyreon()` or `zero()` says that nobody signs out, and the build leaves the code out. The finished files are checked as before: if `resetScope` or `<UserScope>` is in one of them, the build stops and names the file. Without the option nothing changes: what the build cannot tell keeps the code.

Upgrade: none
