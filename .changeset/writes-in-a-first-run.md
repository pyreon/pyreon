---
'@pyreon/reactivity': patch
---

An effect no longer follows signals it never read. When its first run wrote a signal, the readers of that signal ran in the middle of it, and what a text or attribute binding, a `subscribe()` listener or the `equals` of a computed read there was counted as read by the effect. It then ran again whenever one of those signals changed.
