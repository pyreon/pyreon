---
'@pyreon/zero': patch
'@pyreon/core': patch
---

`<Image>`, `<OptimizedImage>` and components made with `createImage()` follow their props: a changed `src`, `alt`, `width`, `height`, `srcset`, `sizes`, `formats`, `placeholder`, `priority`, `loading`, `class`, `style`, `fit` or `decoding` now changes the image, where it kept the values of its first render. A new `src` shows its placeholder until it has loaded. `raw` and `optimize` choose the elements and are still read once, when the image is mounted. An image with `raw` and `priority` is now loaded eagerly (it had `loading="lazy"`).

The types of `<img>` take a function for `loading` and `fetchpriority`, as for `src` and `sizes`: `loading={() => img.loading}` with the values of `useImage()`.
