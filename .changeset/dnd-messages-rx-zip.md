---
'@pyreon/dnd': minor
'@pyreon/rx': patch
---

dnd: `useSortable` takes `messages` to translate its screen-reader text: `roleDescription`, `instructions`, `pickedUp`, `moved`, `dropped` and `cancelled`. A key left out or set to `undefined` keeps its English default, and the defaults are exported as `defaultSortableMessages`. An accessor `roleDescription` or `instructions` follows a reactive locale; the announcement functions run when they are announced. The `SortableMessages` and `SortableAnnouncement` types are exported (#5148).

rx: `zip` called with only plain arrays is typed as the array it returns, for 2, 3 and 4 sources. Its reactive overload came first and matched that call too, so the result was typed `Computed` and calling it threw (#5227).
