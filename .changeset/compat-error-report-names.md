---
'@pyreon/runtime-dom': patch
---

React and Preact mode: when the first run of a component throws, the error report and the message in the console name it by its `displayName` or its own name. Each was called `wrapped` before. An error in a later run or in an effect is still reported as `ErrorBoundary` or `Effect`.
