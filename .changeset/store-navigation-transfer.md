---
'@pyreon/server': patch
'@pyreon/router': patch
'@pyreon/reactivity': patch
'@pyreon/zero': patch
'@pyreon/store': patch
---

Store state now reaches the browser on a client navigation too (#5164). The `/_pyreon/data` answer carries `transfer: [{ k: 'store', v }]` with every store field the server wrote during that request (its guards, middleware and server loaders), whatever the value: a logout's `user.set(null)` or a checkout's `items.set([])` reaches a browser that still holds the old value. A field nobody wrote is not sent, so what the visitor changed there is kept. The router applies it when the navigation commits, in the same step as the new route, and a superseded navigation applies none of it. What a store's `setup()` itself sets is not sent on a navigation (it reaches the browser on the next full page load). `ssr: false` stores are never sent, an unserializable store is reported with its id and left out, and the answer stays `private, no-store`. A `renderMode: 'spa'` route's data request carries the state too, though its full page load sends none. The browser's transfer queue no longer keeps entries it has applied, so a long session of navigations does not grow it. The router and the store's browser code gain nothing for this beyond pushing the entries onto the page's queue.
