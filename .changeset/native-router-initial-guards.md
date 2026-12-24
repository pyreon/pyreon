---
'@pyreon/native-router-swift': patch
'@pyreon/native-router-kotlin': patch
'@pyreon/native-compiler': patch
---

The global guards of `createRouter({ beforeEach })` cover the page an app opens on, on iOS and Android: the link that launches it and its start page (`/`, or a tab's first page).

**What to check in your app:** if a global guard refuses `/`, the app now opens on the refused view (your `*` page, or an "access denied" text) until it navigates. Send a signed-out user to the login page when the app mounts: `onMount(() => { if (!signedIn()) router.replace('/login') })`. The guide has the whole pattern: https://pyreon.dev/docs/multiplatform. Rebuild your native apps to get this.

- Guards, `beforeEnter` and `afterEach` receive the path the page is chosen by, without the query, the fragment and empty segments: `/admin` for `/admin?x=1` and `/admin/`.
- A guard that throws refuses the navigation.
- A page opened over a refused start page has no back button on iOS, and the system Back leaves the app on Android.
- `router.replace(…)` and a change of tabs ask about the start page of the stack again.
- On iOS, a link to the running app opens in the router that is on screen.
- Two files of one app may each have an inline guard.
