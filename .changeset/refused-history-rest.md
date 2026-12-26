---
"@pyreon/router": patch
"@pyreon/auth": patch
"@pyreon/zero-content": patch
"@pyreon/loom": patch
"@pyreon/atlas": patch
---

An app goes on when the browser refuses to write its history (Safari allows 100 writes in 10 seconds), now in these places too:

- A router in hash mode shows the page of the entry that Back or Forward goes to, also when that entry has the address that is already on screen.
- When a guard refuses a step Back or Forward, the browser returns to the entry of the page on screen, also after two or three quick steps; it stopped one or more entries off. The entry gets the address of that page, if the browser had refused to write it before. What the app itself has added to the address (`?tab=2`) stays.
- `useOidc()` completes the sign-in and removes the code from the address as soon as the browser allows it.
- A click in the table of contents scrolls to the heading, and the pages of Loom and Atlas keep working. The address follows with the next accepted write.

Upgrade: none
