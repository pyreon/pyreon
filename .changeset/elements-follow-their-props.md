---
'@pyreon/elements': patch
---

Elements follow props that change after they were shown. HTML content (`dangerouslySetInnerHTML`) of `Element` and `Text` stayed as it was at first. `Overlay` and `useOverlay` kept the listeners of the first `openOn`, `closeOn`, `type`, `closeOnEsc` and `parentContainer`, and an open overlay stayed where it was when its alignment changed. The trigger of an `Overlay` now also says what kind of popup it has when `type` changes.
