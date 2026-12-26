---
'@pyreon/compiler': patch
---

An element inside a spread child builds: `<b>{...[<i>x</i>, <u>y</u>]}</b>` compiles to valid code with the Rust backend too (#5575).
