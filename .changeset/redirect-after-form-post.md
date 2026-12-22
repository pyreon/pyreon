---
'@pyreon/zero': patch
---

A redirect after a form post is a 303, so the browser opens the new page with a GET.

A redirect while the page renders again after a form post is a 303, whatever status it names and wherever it goes. This holds for every redirect the framework makes in answer to a post: an action's `redirect()` (as before), a `redirect()` a loader, a guard or a component makes while the page renders again with the action's result, `requireUser({ redirectTo })`, and the preview handler. The status the redirect asks for (`307` by default) still answers a `GET` or `HEAD`. A redirect your middleware or API route builds itself as a `Response` keeps its status.
