---
"@pyreon/core": minor
---

**Breaking (types):** `defaultValue` is not an attribute of `<select>` in JSX any more. It compiled and did nothing. A plain `value` is where the select starts: `<select value="b">`.
