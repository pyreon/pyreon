---
"@pyreon/reactivity": minor
"@pyreon/runtime-dom": minor
"@pyreon/kinetic": minor
"@pyreon/core": patch
---

Content that leaves with an animation rests: from the start of the leave to its end, nothing in it runs, no text, no attribute, no condition and no `effect()`. This holds for `<Transition>`, for the items of a `<TransitionGroup>`, and for all modes of `kinetic()`.

```tsx
<Transition name="fade" show={() => user() !== null}>
  <div class="card">{user().name}</div>
</Transition>
```

After `user.set(null)` the card fades out with the name on it.

- When a leave is cancelled, everything in the content that has missed a change runs once, with the values of that moment.
- When a leave ends, the content is unmounted and its cleanups run, as before.
- The class and the style of the element rest too. Event handlers in it still work, and the rest of the page goes on.
- `<Transition>` and `<TransitionGroup>` read `name` and the other class props when an enter, a leave or a move starts. So `name={isForward() ? 'slide-left' : 'slide-right'}` works, also when it changes together with `show`.
- Content that stays on the page while it is hidden does not rest: a `<KeepAlive>`, and kinetic content that was hidden at the start.
- In one update, parents now run before a plain text too, as they already did before an attribute. So an effect may see the new page a moment earlier than before.

Upgrade: manual — an `effect()` in content that leaves waits until the leave is cancelled, and does not run when it ends. Move an effect that has to run in between out of that content, or use `onBeforeLeave` (`onLeave` in kinetic). A reactive class on the child that sets the direction of the animation belongs in `name`.
