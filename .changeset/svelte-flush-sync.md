---
"@pyreon/svelte-compat": patch
---

`flushSync()` brings the page up to date before it returns: the components that wait for a re-render have rendered and `onMount` callbacks that wait have run. Until now it only called the function.
