---
"@pyreon/router": patch
"@pyreon/auth": patch
"@pyreon/zero-content": patch
"@pyreon/loom": patch
"@pyreon/atlas": patch
---

An app goes on when the browser refuses to write its history (Safari allows 100 writes in 10 seconds), now in these places too:

- A router in hash mode shows the page of the entry that Back or Forward goes to, also when that entry has the address that is already on screen.
- When a guard refuses a step Back or Forward, the entry gets the address of the page on screen, if the browser had refused to write it before. After two quick steps the browser returns to the entry of that page; it stopped one entry off.
- `useOidc()` completes the sign-in and removes the code from the address as soon as the browser allows it.
- A click in the table of contents scrolls to the heading, and the pages of Loom and Atlas keep working. The address follows with the next accepted write.

Upgrade: none
