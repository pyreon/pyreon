---
'@pyreon/store': patch
'@pyreon/server': patch
'@pyreon/router': patch
'@pyreon/reactivity': patch
'@pyreon/zero': patch
---

Store state now reaches the browser on a client navigation too (#5164). The `/_pyreon/data` answer carries `transfer: [{ k: 'store', v }]` with the store fields the page's server loaders changed from their `setup()` values during that request, and the router hands it to the stores the same way a page's transfer scripts are applied. A field the server changed replaces the browser's value; a field it did not touch is not sent, so what the visitor did to it is kept. `ssr: false` stores are never sent, an unserializable store is reported with its id and left out, and the answer stays `private, no-store`. The server records each request store's `setup()` values when it is created; stores in a browser page record nothing.
