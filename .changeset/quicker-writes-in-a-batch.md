---
'@pyreon/reactivity': patch
---

Writing many signals in one batch is quicker: the step that queues the readers of a signal is small enough for the engine to inline again.
