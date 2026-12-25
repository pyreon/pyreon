---
'@pyreon/compiler': patch
'@pyreon/runtime-server': patch
---

`children` on an element is its content, and never an attribute (#5535).

- A component that hands its props on, `h('button', props, props.children)`, renders `<button>Save</button>` on the server, as in the browser. The server also wrote a `children` attribute.
- `<b children="Save" />` renders `<b>Save</b>` everywhere: on the server and inside a larger piece of JSX the element stayed empty.
