---
"@pyreon/lint": patch
---

`pyreon/no-props-destructure` leaves Plain Mode files alone: `function Card({ title }) { … }` is how a component is written there, and `title` stays live. In other files its message now names your props (`access as props.title, props.size`) and the `splitProps` call for a rest.
