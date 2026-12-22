/**
 * The status of a redirect zero makes in answer to a request with `method`.
 *
 * A browser repeats a form post at the new address for a `307` or `308`, body
 * included. After a post the visitor is to open the new page, so every
 * redirect zero makes then is a `303`: the browser opens it with a GET. For a
 * `GET` or `HEAD` it is `status`, what the redirect asked for.
 *
 * One rule for every source: an action's `redirect()`, a loader's, a guard's or
 * a component's while the page renders again with the action's result, and the
 * middleware zero ships (`requireUser`, the preview handler). A `Response` the
 * app builds itself keeps its status: that is the app's choice.
 */
export function redirectStatus(method: string, status: number): number {
  return method === 'GET' || method === 'HEAD' ? status : 303
}
