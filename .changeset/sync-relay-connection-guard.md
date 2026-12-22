---
'@pyreon/sync': patch
---

The relay (`createSyncServer`) handles every connection on its own. The upgrade's request target is read as a path and a query only, so `//notes` is the room `notes`, and a target that is no URL closes that socket with 1008. An `allowedOrigins` function that throws rejects the connection with 4403, as a throwing `authorize` rejects it with 4401. Any unexpected error while a socket is handled closes that socket with 1011 and is logged; the relay and every other client keep running.
