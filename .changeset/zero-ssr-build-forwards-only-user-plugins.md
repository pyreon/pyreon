---
'@pyreon/zero': patch
---

Fix `zero build` failing in `ssr`, `isr` and `ssg` mode under vite 8.4 with `[plugin native:manifest-compatible] TypeError: Cannot read properties of undefined (reading 'type')`. The server sub-build was given the outer build's whole resolved plugin chain, Vite's internal plugins included, so they ran twice. It now forwards only the plugins listed in your Vite config. The sub-build also inherits the client build's `build.cssTarget`, `build.cssMinify` and `css` options, so a stylesheet imported with `?url` gets the same hashed file name the client build wrote. On 0.54, install `vite@~8.3.8` until you can upgrade.
