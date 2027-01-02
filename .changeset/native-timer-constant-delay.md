---
"@pyreon/hooks": patch
---

On iOS and Android, the delay of `useInterval`, `useTimeout`, `useDebouncedValue`, `useDebouncedCallback` and `useThrottledCallback` can be a constant of the file or of the component, or a calculation with numbers and constants: `useInterval(() => poll(), 5 * SECOND)`.

Since 0.64, a timer with such a delay runs there as it does in a browser.

Upgrade: none
