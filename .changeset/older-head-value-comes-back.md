---
"@pyreon/head": patch
"@pyreon/core": patch
"@pyreon/runtime-dom": patch
---

When a head goes, the values it covered are back. A page with a title and a description opens a dialog with a head of its own (`<HeadProvider context={createHeadContext()}>`, a second provider beside the first one, or another app) that sets them too: the later head is shown, and after it is gone the title and the description of the page are there again. Before, the description was gone and the title of the dialog stayed. It is the same for the attributes of `<html>` and `<body>`, and class names of several heads add up. Two heads that start on one page of the server each take over their own tags, so an inline script does not run twice.

A component that throws after its `useHead()` leaves nothing behind: its title and its tags go, and those of the page are back.

A part of a server-rendered page whose code still loads keeps its class names on `<html>` and `<body>` when the page around it sets one too, such as the class of a theme.

Upgrade: none
