---
"@pyreon/head": patch
"@pyreon/core": patch
"@pyreon/runtime-dom": patch
---

When a head goes, the values it covered are back. A page with a title and a description opens a dialog with a head of its own (`<HeadProvider context={createHeadContext()}>`, a second provider beside the first one, or another app) that sets them too: the later head is shown, and after it is gone the title and the description of the page are there again. Before, the description was gone and the title of the dialog stayed. It is the same for the attributes of `<html>` and `<body>`, and class names of several heads add up. When two apps on one page both set a title, the one that started later has the tab, also when the other one goes to another page. Two heads that start on one page of the server each take over their own tags, so an inline script does not run twice.

A component that throws after its `useHead()` leaves nothing behind: its title and its tags go, and those of the page are back.

What something else changes on the page stays until `useHead()` has another value for it: a class name that a theme switcher swaps on `<html>`, the title and the `lang` of a page that the browser translates, the `media` of a stylesheet. Before, each change of a head wrote all of its values again.

A value of a tag that is not text, such as a number from JSON, becomes text in the component that says it. One that throws there costs only what that component says, not the head of the whole page.

In a test, unmount each app at the end. A test that only removes the `[data-pyreon-head]` elements finds them again at the next change, as long as their app is still mounted.

A part of a server-rendered page whose code still loads keeps its class names on `<html>` and `<body>` when the page around it sets one too, such as the class of a theme.

Upgrade: manual — only for a page with two apps that both set a title: before, the tab showed the title that was written last, now it shows the one of the app that started later. Nothing to do for everybody else.
