---
'@pyreon/atlas': patch
'@pyreon/native-compiler': patch
---

Atlas loads a component from a folder with a space or an accented letter in its name, and from a page file like `[id].tsx`. The native compiler keeps its check results in `node_modules/.cache` in such a folder too. A path with `#` or `?` in it does not work, because Vite reads those characters as part of a URL.
