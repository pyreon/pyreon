---
"@pyreon/zero": patch
---

- `cloudflareAdapter()`, `vercelAdapter()` and `netlifyAdapter({ edge: true })` serve a file whose name has a space or a letter such as `ö` as the file. The route list had the name as it is on the disk (`/größe.pdf`), and a request has it encoded (`/gr%C3%B6%C3%9Fe.pdf`), so the server answered with a page.
- `cloudflareAdapter()` sends every prerendered page from its file, also the ones that have no rule in `_routes.json`, which accepts 100. The worker rendered those again.
