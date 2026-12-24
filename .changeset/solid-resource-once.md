---
'@pyreon/solid-compat': patch
---

- A resource made in a component sends one request, and another one only when its source changes or after `refetch()`. `createResource(fetcher)` and `createResource(true, fetcher)` sent requests without end. What the fetcher itself reads or writes no longer starts a request.
- `resource.latest` holds the last value inside a component; it was always `undefined`.
- `from()` starts its producer once per component and ends it when the component is removed.
