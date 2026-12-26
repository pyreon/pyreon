---
"@pyreon/hooks": minor
"@pyreon/core": patch
---

Three hooks do what they promise. `useElementSize` gives the content box from the first value on, and the whole element with `{ box: 'border-box' }`. Before, the first value was the border box and later ones the content box, so with padding the number changed although the element did not. `useInertOthers` disables what is added to the page while the panel is open, too. Live regions stay active wherever they are, so a toast is announced and can be closed, and so do the portals of the panel, such as the menu of a select in it. The new option `keep` names other elements that stay usable, with a CSS selector. `useInfiniteScroll` reports a load that fails to `registerErrorHandler`, once, and tries again on the next scroll, also when the load drives the option `pending`. Before, the error was lost.

Upgrade: manual — where the size of the whole element is needed, pass `{ box: 'border-box' }` to `useElementSize`. The popup of another library that adds itself to `<body>`, such as a date picker in a dialog with `useInertOthers`, has to be named: `{ keep: '.flatpickr-calendar' }`. A warning in development names the element.
