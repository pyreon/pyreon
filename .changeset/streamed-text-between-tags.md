---
'@pyreon/runtime-server': patch
---

While a page streams, a late Suspense boundary, its styles and a component's `redirect()` are written only between elements: never inside a tag, an element that holds text (such as `<title>`, `<textarea>`, `<script>` or `<style>`), or an `<svg>`, `<math>`, `<select>`, `<colgroup>` or `<template>`. Such an element goes out in one piece, as soon as everything in it is ready.
