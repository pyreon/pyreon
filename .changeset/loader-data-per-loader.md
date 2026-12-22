---
'@pyreon/router': patch
---

Each loader keeps its own data. A layout and its index page, or two routes with the same `loaderKey`, no longer show each other's data: cache entries and shared in-flight runs belong to the loader function plus its key. Routes that use the same loader function with the same `loaderKey` still share one entry, and `invalidateLoader` takes the same keys as before.

The data sent with a server-rendered page also reaches the right layout or page when several of them are at one path and not all of them have a loader.
