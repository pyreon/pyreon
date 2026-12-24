---
'@pyreon/core': minor
'@pyreon/runtime-server': minor
---

The server writes a name that is in no standard as the browser does: in lower case. `<my-upload acceptTypes="image/*" />` is `accepttypes` everywhere, and `dataTestId` is no longer `data-test-id` in server HTML only. Write a data attribute with its dashes, as JSX types it. SVG's presentation attributes (`strokeWidth`) still get their dashes.

`EVENT_HANDLER_ATTRS` is no longer exported from `@pyreon/core`. Call `isEventHandlerAttr(name)`: whether a name is an event handler follows from its form, and the list was not used any more.
