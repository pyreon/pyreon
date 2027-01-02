---
"@pyreon/elements": patch
---

An `Overlay` without room on either side of its trigger stays in the window. A menu that is 344 wide, at a button in a window 360 wide, began at -197, where most of it could not be seen. It takes the side with more room now and moves into the window, where it can cover the trigger. One that is larger than the window shows its top and its left side. The same goes for `useOverlay`, in all four directions and for each `alignX` and `alignY`.

A layer that covers its trigger takes the clicks there, so `closeOn: 'clickOnTrigger'` cannot close it. Where a layer can be larger than the room beside its trigger, use `closeOn: 'clickOutsideContent'`. The content gets `hideContent` with it, for a button of its own that closes the layer.

Upgrade: none
