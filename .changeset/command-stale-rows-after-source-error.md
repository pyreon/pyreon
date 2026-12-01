---
'@pyreon/command': patch
---

An async source that fails for the current query no longer keeps listing the rows it returned for an earlier query. `results()` drops that source's rows when its request rejects, throws or returns a non-array, so they can no longer be made active or run next to the error; the other inline sources and the static commands keep theirs. The previous rows still stay while a newer request is pending, an aborted request is still not an error, and a superseded request that settles late is still ignored. The default dialog now shows the error with a new `<CommandError>` part (aria-hidden; the live region already announces it), instead of an empty list.
