---
'@pyreon/kinetic': patch
---

In a React or Preact app a component from `kinetic()` follows the state of the app: `show={count > 0}` opens and closes it, and its content shows the current state. A single element, a preset and `.collapse()` keep their content while they are open and animate. The rows of `.stagger()` and `.group()` are built again with each render of their parent, so they change without an animation there.
