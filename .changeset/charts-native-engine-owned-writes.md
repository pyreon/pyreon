---
'@pyreon/charts': patch
---

The pie label layout and the treemap row layout pass a copy of the array they write afterwards (`shiftOnY(list, [...ty], …)`, `worstRatio([...row], …)`), so the native chart engine is generated with no aliasing warning under the native compiler's sole-owner rule. The web result is unchanged.
