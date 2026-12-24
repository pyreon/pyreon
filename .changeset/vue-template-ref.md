---
'@pyreon/core': patch
'@pyreon/vue-compat': patch
---

- A component with a template ref (`const input = ref(null)`, `<input ref={input} />`) rendered without end, because each render stores a new element and each write asked for a render. Now an element that stores itself in a ref asks for one only when a render has read that ref, directly or through a `computed`, and only when the element appears or goes. Reading it in `onMounted`, a handler or a watcher is fine.
- Writing the number, string, boolean or `null` that a `ref` already holds renders nothing. So an element, a watcher or `onUpdated` may measure a number into a `ref`.
- Still without end: a watcher that copies the element into a second ref the component shows, and a watcher or `onUpdated` that stores a new object on every update. The vue-compat page says what to write instead.
