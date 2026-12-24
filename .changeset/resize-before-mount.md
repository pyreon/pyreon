---
"@pyreon/hooks": patch
---

`useWindowResize` and `useBreakpoint` no longer miss a window that is resized between the setup of a component and its mount. They read the window again when they start to listen.
