---
"@pyreon/zero": minor
---

An exact key of `routeRules` wins over a pattern, for `renderMode`, `hydrate` and `frame`. With `'/'` and `'/**'` the home page has the rule of `'/'`, and with `'/docs'` and `'/docs/**'` the page `/docs` has the rule of `'/docs'`.

Upgrade: manual — If `routeRules` has an exact key and a pattern that is for the same page too, such as `'/docs'` and `'/docs/**'`, the exact key decides about that page. Check that it says what you want for it, and remove it if the pattern should decide.
