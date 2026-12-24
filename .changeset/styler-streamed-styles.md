---
'@pyreon/runtime-server': patch
'@pyreon/server': patch
'@pyreon/styler': patch
---

A streamed page keeps its styles. The content of a late `<Suspense>` boundary had none between hydration and the arrival of its component's code, because the stream wrote the styles into the app's container, where hydration removes what no component claims (#5552).

All styles of a stream are now in the `<head>`. What the page used up to its first flush goes out with the head, at the place where a page in `string` mode has its styles, so your own stylesheet wins or loses against them in the same way in both modes. Later styles come with the part of the page that uses them: in front of the content of a boundary, and each time the server waits for a component of the page itself. A script moves them into the head, for a boundary before its content shows. The scripts of a stream remove themselves, also when they are in the middle of the app. So a boundary that arrives in a row of a list no longer leaves that row with its content twice after hydration. Without JavaScript the styles apply where they are.

In the browser the styler takes these rules over, as it does on a page in `string` mode. It writes none of them a second time, also when a custom property of a global style holds an SVG, and `sheet.clearAll()` removes them.
