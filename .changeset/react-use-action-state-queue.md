---
'@pyreon/react-compat': minor
---

`useActionState()` runs its actions one after the other, as in React. Two submits in a row both started from the same state, so the result of the first was lost.

- `dispatch` stays the same function, and it calls the action of the last render.
- An action that fails reaches the nearest error boundary, and the calls behind it are dropped. The form stayed pending for good.
- `react-dom` has `useFormState`, its former name.
