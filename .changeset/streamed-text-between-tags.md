---
'@pyreon/runtime-server': patch
---

A streamed page hands over an opening tag, and a `<title>`, `<textarea>`, `<script>` or `<style>` with its text, in one piece. A streamed Suspense boundary no longer lands inside an opening tag, and a `redirect()` in a component takes effect also when it follows a full 4 KB batch.
