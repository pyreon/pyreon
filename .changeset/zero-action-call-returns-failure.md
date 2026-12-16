---
'@pyreon/zero': minor
'@pyreon/compiler': patch
'@pyreon/router': patch
---

A server action called directly in the browser returns the failure its type promises (#5136).

`defineAction(schema, handler)` is typed `Action<T | ActionFailure<ActionInputError>>`, and on the server `await createPost(input)` returned the schema's `422` failure. In the browser the same call threw `new Error(body.error)` for every non-2xx answer, so `isActionFailure(result)` was never true and the field errors were dropped. Every caller of an action now reads its answer through one function, and each ends the way the action's type says:

- A `fail(status, data)` the handler returned, the schema's `422` included, resolves a direct call with an `ActionFailure` (`status` and `data` intact) in the browser, as on the server. A `fail(500, …)` is a failure too, never confused with a crash.
- A thrown error, or an answer the action did not produce, rejects the call: a middleware refusal (`401`, the origin `403`, `413`), an unknown action, a proxy's error page, a network failure. The message carries the HTTP status. `useSubmission` keeps that status in `status()` (it was `500`, or nothing for a JSON refusal).
- A redirect is followed by one rule for every caller: a path in the app goes through the active router (so `base` applies; it used `location.assign` with the base-less path), an `http(s)` URL loads as a page (the router used to rewrite it to `/`), and a target that is not navigable (`javascript:`, `//host`) is never followed. A direct call whose action redirects in-app starts the navigation and rejects with the redirect error, as on the server (it resolved with `null`); check `isRedirectError(err)`, now exported from `@pyreon/zero/actions`. If the router navigation a redirect starts fails, the router reports it once (`onError`, else the console) for every caller, never as an unhandled rejection. A call nobody awaits (`onClick={() => save()}`) does not report that as an unhandled rejection; a real failure is still reported.
- When middleware in front of the action redirects (a sign-in gate), the server turns the redirect into an answer the browser's `fetch` can read, and the browser loads the sign-in page, on this origin or another (Auth0, Okta: a cross-origin redirect used to fail as "Failed to fetch"). A `next=` that named `/_zero/actions/<id>` names the page the visitor was on. Any other answer of a gate (`401`, `403`) rejects the call with its status. A `307`/`308` back to the same action request runs the action and returns its answer.
- An answer without zero's action answer header is never read as an action's answer: a static host's page or a foreign JSON body is an error naming the endpoint to check, with its real status. An unknown action says to reload the page (it was built before the latest deploy).
- The direct call posts to `<base>/_zero/actions/<id>` (it ignored `base`; with no active router it uses the `base` the plugin built the app with), and refuses an argument holding a `File`, `Blob` or `FormData`, which JSON sent as `{}`.
- A handler that returns nothing resolves the call with `undefined` in the browser too (it was `null`), and `useSubmission().result()` is `undefined` after it.
- A handler that returns or throws a `Response` is reported as an error with a `[Pyreon]` message on every path (a returned one was sent as `{}`).
- `<Form onSuccess>` runs only when that submission succeeded. A redirect after an earlier success called it again with the old result, and of two forms of one action only the last one submitted got its `onSuccess`.

In production the browser's messages are short (`[Pyreon] Action failed: HTTP <status>`, `… was called directly with a binary argument`, `[Pyreon] Action redirect to "…" is not navigable`); a development build adds the explanation, and `pyreon doctor diagnose` (the MCP `diagnose` tool) explains each short form.

The direct call and `<Form>` send `X-Zero-Action: 1`; `/_zero/actions/<id>` answers that header with the same JSON envelope page form posts use. Other clients of the endpoint get the plain answers as before.

- `<Form>` and `useSubmission` on a new page still read the answers of a zero server from before this change (a rolling deploy), when the body is exactly the old envelope at its status and no redirect was followed. A direct call to an old server rejects until the server is updated.
- A cross-origin caller needs `X-Zero-Action` in the CORS allowed headers and `X-Zero-Action-Answer` in the exposed headers (`corsMiddleware({ allowedHeaders, exposedHeaders })`).
- `classifyRedirectTarget(target, outcome?)` (`@pyreon/router`) takes what the caller does with a blocked target for its development warning; for an action's redirect it says that nothing navigates instead of `Redirecting to "/" instead.`

Upgrade: manual — code that wrapped a direct action call in try/catch to read a validation failure must check `isActionFailure(result)` on the resolved value instead; a 4xx the action returned no longer rejects. A direct call whose action redirects in-app now rejects with the redirect error: code that awaits it (`await save()` inside an async handler) and shows its error (`catch (e) { show(e.message) }`) adds `if (isRedirectError(e)) return` first. A proxy or host that answers `/_zero/actions/*` itself must pass zero's answers through with their `X-Zero-Action-Answer` header.
