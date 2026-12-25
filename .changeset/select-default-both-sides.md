---
'@pyreon/runtime-dom': patch
---

The first value of a `<select value>` is its default in the browser too: the option gets the `selected` attribute, as in the server's HTML, so `form.reset()` goes back to it on every page. Later values only change what is selected. In an app where `trackSelectOptions` is on and that also has selects of the React or Preact layer, those get the attribute too. An `<option selected>` has its attribute in happy-dom as well.
