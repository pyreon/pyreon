---
'@pyreon/flow': patch
---

`<Controls>` follows its props: `position`, `showZoomIn`, `showZoomOut`, `showFitView`, `showLock` and its children. `<Controls position={wide() ? 'bottom-left' : 'top-left'} />` stayed in its first corner before. A button that stays keeps its element and its focus.

Upgrade: none
