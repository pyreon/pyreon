---
'@pyreon/compiler': patch
---

The native (Rust) backend now compiles JSX in every syntactic position, as the JavaScript backend does. It used to leave JSX untransformed in parameter and destructuring defaults (for example `({ icon = <b>{count()}</b> }) => …`), TypeScript `namespace` and `module` bodies, decorator arguments, `extends` expressions, `accessor` fields, computed keys and a few other positions. That JSX then rendered without Pyreon's lowering and read its signals only once.
