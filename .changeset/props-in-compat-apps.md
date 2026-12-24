---
'@pyreon/runtime-dom': patch
'@pyreon/react-compat': patch
'@pyreon/preact-compat': patch
'@pyreon/zero-content': patch
---

In a React or Preact compat app, a Pyreon component stays as it is when its parent renders again, with its state and its elements, and shows the props of now. A prop that it reads in a function, an effect or JSX changes in place. A prop that it reads only while it sets up mounts it again, but only when the value is really another one: a new inline handler, and an object or array with equal content, are no change. A function that it calls while it sets up, like the `trigger` of an `Overlay`, or an inline function in an object, is another one with each render. So the component starts over then, as before, and shows the state of now.

`Children` of React and `toChildArray` of Preact see each child on its own also in a component that a Pyreon component shows, and so do `List` with `wrapComponent` and the `Tabs` of `@pyreon/zero-content`.
