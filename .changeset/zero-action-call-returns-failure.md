---
'@pyreon/zero': minor
---

A server action called directly in the browser returns the failure its type promises (#5136).

`defineAction(schema, handler)` is typed `Action<T | ActionFailure<ActionInputError>>`, and on the server `await createPost(input)` returned the schema's `422` failure. In the browser the same call threw `new Error(body.error)` for every non-2xx answer, so `isActionFailure(result)` was never true and the field errors were dropped. Every caller of an action now reads its answer through one function, and each ends the way the action's type says:

- A `fail(status, data)` the handler returned, the schema's `422` included, resolves a direct call with an `ActionFailure` (`status` and `data` intact) in the browser, as on the server. A `fail(500, …)` is a failure too, never confused with a crash.
- A thrown error, or an answer the action did not produce, rejects the call: a middleware refusal (`401`, the origin `403`, `413`), an unknown action, a proxy's error page, a network failure. The message carries the HTTP status. `useSubmission` keeps that status in `status()` (it was `500`, or nothing for a JSON refusal).
- A thrown `redirect()` navigates through the active router (so `base` applies; it used `location.assign` with the base-less path) and the call does not settle (it resolved with `null`). When middleware in front of the action redirects (a login gate), the browser loads the page it redirected to; `<Form>` and `useSubmission` reported `Unexpected token '<'` there.
- A handler that returns nothing resolves the call with `undefined` in the browser too (it was `null`), and `useSubmission().result()` is `undefined` after it.
- A handler that returns or throws a `Response` is reported as an error with a `[Pyreon]` message on every path (a returned one was sent as `{}`).
- `<Form onSuccess>` runs only when that submission succeeded. A redirect after an earlier success called it again with the old result.

The direct call and `<Form>` send `X-Zero-Action: 1`; `/_zero/actions/<id>` answers that header with the same JSON envelope page form posts use. Other clients of the endpoint get the plain answers as before.

Upgrade: manual — code that wrapped a direct action call in try/catch to read a validation failure must check `isActionFailure(result)` on the resolved value instead; a 4xx the action returned no longer rejects.
