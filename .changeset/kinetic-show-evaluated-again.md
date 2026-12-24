---
'@pyreon/kinetic': patch
---

Content stays when its condition is evaluated again and is still true. `show={items().length > 0}` started the leave animation when a second item came, and the content was gone. This holds for `kinetic()` in every mode and for `Transition`, `Stagger` and `Collapse`.
