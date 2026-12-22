---
'@pyreon/router': patch
---

Each loader keeps its own data. A layout and its index page, or two routes with the same `loaderKey`, no longer show each other's data: cache entries and shared in-flight runs belong to the loader function plus its key. `invalidateLoader` takes the same keys as before; a predicate also sees the keys of loaders that are running, and may see a key twice.

Routes that use the same loader function with the same `loaderKey` still share one entry. In a zero app in SSR or SPA mode every route has its own loader function, also when two routes re-export one loader or a page is expanded per locale: each loads its own data, with one more request.

The data sent with a server-rendered page also reaches the right layout or page when several of them are at one path and not all of them have a loader. If your client entry has no hash in its file name (`clientEntry: '/dist/client.js'`), purge cached HTML when you update: the new script does not find such a page's data in HTML written by an older version.
