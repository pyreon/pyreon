---
"@pyreon/elements": patch
---

An `Overlay` without room on either side of its trigger stays in the window. A menu that is 344 wide, at a button in a window 360 wide, began at -197, where most of it could not be seen. It takes the side with more room now and moves into the window, where it can cover the trigger. One that is larger than the window shows its start. The same goes for `useOverlay`, in all four directions and for each `alignX` and `alignY`.

Upgrade: none
