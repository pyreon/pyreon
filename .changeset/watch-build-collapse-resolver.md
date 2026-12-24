---
'@pyreon/vite-plugin': patch
---

With `pyreon({ collapse })`, every build of `vite build --watch` has a collapse resolver of its own. A build that starts while the one before it is still closing collapses its components too, a resolver that did not start is tried again by the next build, and one that is still starting when a build ends is closed.
