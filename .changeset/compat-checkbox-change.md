---
'@pyreon/react-compat': patch
'@pyreon/runtime-dom': patch
'@pyreon/core': patch
---

`onChange` of a controlled checkbox or radio runs when React runs it.

A checkbox or radio with a `checked` prop did not call `onChange` when an `onClick` on the way up the page had updated the state first: the render that followed put the box back before its `change` event. Now `onChange` comes from the click, after every `onClick` and before the render they cause.

A controlled box also shows what the state says after each click, together with the radios of its group. One whose `onChange` does not update the state goes back to what it was.
