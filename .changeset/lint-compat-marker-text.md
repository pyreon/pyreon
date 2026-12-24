---
'@pyreon/lint': patch
---

`pyreon/require-native-compat-marker` says what happens without the marker today: in a React or Preact compat app the body of the component runs again with each render, so its hooks and effects start again and a signal made in it goes back to its first value.
