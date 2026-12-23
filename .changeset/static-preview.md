---
'@pyreon/zero': patch
---

`zero preview` and `vite preview` answer a static build (`mode: 'ssg'`) like a static host. A page opened without the final slash (`/posts`) got the home page, and with it the data of the home page, so a page with a loader failed with `Cannot read properties of undefined`. An address that does not exist got the home page with status 200. Now a path gets the page written for it, a redirect recorded by the build is followed, and everything else gets the nearest `404.html` with status 404. The build is read for each request, so an open preview shows the next build too. An entry of `_redirects.json` that is no redirect is skipped with a warning. Apps with `mode: 'spa'` still fall back to `index.html`, and server builds are previewed as before.
