---
'@pyreon/styler': patch
---

A `createGlobalStyle` has one place among the rules, on a page that only the client renders, on a page from the server and after hydration.

- **After hydration** its rules are in the stylesheet once. The client wrote them a second time, behind the components, so a global rule could win over a component that it lost to before.
- **On the server** a static global style comes where it is defined, between the components before it and after it. It was in front of all of them. The client already wrote it where it is defined.

If a global style and a component set the same property on an element with the same specificity, the one that is defined later wins on every page. A global style that depends on the theme or on its props comes after the static components.

**Check your code if you stream pages** and a static global style has a layer of its own, such as `@layer reset { … }`. The order `elements, rocketstyle, instance` is now declared in front of it, as on a page that is rendered as a whole, so `reset` is above the three and wins over a component. To keep it below them, declare the order yourself in front of the styles of Pyreon, for example in the `<head>` of your template: `<style>@layer reset, elements, rocketstyle, instance;</style>`.
