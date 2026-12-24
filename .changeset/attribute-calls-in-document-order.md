---
'@pyreon/compiler': patch
---

A call in an attribute runs before the component inside that element, as on the server and with `h()`. In `<div aria-labelledby={'l-' + createUniqueId()}><Child /></div>` the compiled client ran `Child` first, so the two ids were swapped between the server's HTML and the client.
