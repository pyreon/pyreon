---
"@pyreon/compiler": minor
---

Plain Mode: the default of a prop has the value JavaScript gives it. In `function Field({ id = createId(), items = [] }) { … }` the id is made once for each `Field` that gets none, and every read of `id` is that one; before, each place that read it made another, so a label and its input had different ids. `items = []` is now one array for each component: what you push into it is there in the next read.

Such a default still follows what it reads (`{ label = t('save') }` changes with the locale), and a default that holds an element (`{ icon = <Star /> }`) makes one for each place that reads it. A function in a default can read a prop that is declared after it, and `this` and `arguments` in a default are the component's. `null` counts as not given, as before.

The `diagnose` tools explain the warning "props destructuring kept, read once, not live". The output for Swift and Kotlin does not change.

Upgrade: manual — if a component counts on a new array or object at each read of a prop that was not given, take a copy there: `[...items]`.
