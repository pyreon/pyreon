---
'@pyreon/zero': patch
'@pyreon/router': patch
---

The `node`, `bun` and `deno` runners share one static-file resolver, and every request gets an answer.

- A static path is decoded once and must name a public file inside the client folder. File names that need encoding (`/my%20file.pdf`) are served by all three runners, and the Deno runner now honours `base`. A symlink is served only when it leads to a public file inside the client folder; copy a file that lives elsewhere into `public/`.
- All three serve files without an extension (`/.well-known/apple-app-site-association`, `/CNAME`), answer `HEAD` for a file, match file types without regard to case (`/logo.PNG`), revalidate `sw.js` and `*.webmanifest`, and answer a malformed escape (`/%`) with 400. A path that names no file goes to the app.
- The Deno runner needs to read the client folder only: `deno run --allow-net --allow-env --allow-read=dist/client dist/main.js`.
- A `TRACE` request is answered with 501, and a response that Node or Deno cannot write with 500. The runners and the dev server keep serving after either.
- `safeRedirectLocation` returns a value that is always a valid `Location` header: characters a header cannot carry are percent-encoded, so the redirect names the same URL. The preview endpoint, form posts and the dev server use it too.
