---
'@pyreon/runtime-dom': patch
---

`<Transition>` and `<TransitionGroup>` end on time, and an item that comes back to a group while it is leaving stays.

**A returning item**

- The item stops leaving and enters again on the same element, with its state and at its place in the new order, as `<Transition>` does when `show` flips back. It used to finish its leave and stay away, although the list had it. `onAfterLeave` is not called for a leave that was stopped.
- An item that is removed while it enters or moves no longer gets a late `onAfterEnter`, and unmounting the group before the first frame of an animation calls nothing afterwards.
- A list change moves only the elements that are out of place. The others keep their focus, their scroll position and their running transition, and a leaving item stays where it was instead of jumping to the start.
- `onAfterLeave` runs after the element is out of the document, as in `<Transition>`.
- `render` may be a function declared on its own (`render={row}`): its compiled element now animates and follows the order too.
- Rows whose content unmounts the page while they are being built end too. Their effects used to keep running.
- An `onBeforeLeave` that unmounts the page starts no leave. `onAfterLeave` used to be called afterwards, and in a group the row's `onUnmount` ran twice and a new row was still built.

**The end of an enter or leave**

- It ends when all CSS transitions and animations it started have finished, on the element and inside it. Only the first end event used to count, so a child's short transition could cut a leave, and a property with a longer transition was cut too.
- If it started none, it ends in the next frame: without any CSS, or when the CSS turns motion off for `prefers-reduced-motion`. A removed element used to stay on screen for 5 seconds.
- A leave that contains another one waits for that too.
- All that starts in a frame starts together, so a long list that leaves at once does not block the page.
- When DevTools slows animations down, the enter or leave takes as long as they do.
- In a browser, a `transitionend` event dispatched by a test no longer ends it while the real transition runs.

**The start of an enter**

- The start classes are on the element from the moment it is on the page. They came a moment later, so code that measured the layout in between took the fade-in away. A `ref` on the element comes after them too.
- **Changed:** `onBeforeEnter` runs as soon as the element is added or comes back, right after the start classes are set. So it also runs for an element that goes again in the same tick; for a group item it did not before. An enter that is stopped gets no `onAfterEnter`: the next calls are `onBeforeLeave` and `onAfterLeave`, so undo there what `onBeforeEnter` set up. In the same way a stopped leave gets no `onAfterLeave`, and `onBeforeEnter` comes next. Unmounting the whole component stops either one without a call.
- A class prop may name several classes (`enterFrom="opacity-0 scale-95"`), as the documentation says, or be empty. Both threw an error.
- `show` changing more than once in a tick ends in its last state. After true and back to false, the element used to stay on screen.
- A callback that throws (`onBeforeEnter`, `onAfterLeave`, ...) is logged and reported, and the element still appears or leaves. An error in `onBeforeLeave` used to keep the element on the page.
- **Changed:** an element that hydration takes over does not enter, also with `appear`: the visitor already sees it. `appear` animates what is rendered in the browser.
- **Changed:** a `show` that reads several signals starts an animation only when its own value changes.

An app that uses `<Transition>` gets about 0.5 KB larger, gzipped, and one that uses only `<TransitionGroup>` about 0.7 KB. An app with neither stays the same.
