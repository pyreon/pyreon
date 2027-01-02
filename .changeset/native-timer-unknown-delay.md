---
"@pyreon/hooks": minor
---

On iOS and Android, a delay of `useInterval` or `useTimeout` that only the running app knows (a prop, a signal, a getter) stops the build with a message that names the hook.

Since 0.64, such a timer is not left out with a warning.

Upgrade: manual — write the delay as a number, a constant of the file or a calculation with these, or keep the component out of the native build.
