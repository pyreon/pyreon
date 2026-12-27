---
title: Coming from Angular
description: Signals, computed and effect look the same. This page maps classes, templates, injection and RxJS to functions, JSX, context and signals.
---

If you use signals in Angular, you know the state part of Pyreon: `signal`, `computed` and `effect` have the same names, and you read and write them the same way. The part around them is smaller. A component is a function instead of a class, its template is JSX, and there are no decorators, modules or injectors.

## A component, before and after

```ts
// Angular
import { Component, computed, signal } from '@angular/core'

@Component({
  selector: 'app-counter',
  template: `<button (click)="add()">{{ count() }} / {{ doubled() }}</button>`,
})
export class Counter {
  count = signal(0)
  doubled = computed(() => this.count() * 2)

  add() {
    this.count.update((n) => n + 1)
  }
}
```

```tsx
// Pyreon
import { computed, signal } from '@pyreon/reactivity'

export function Counter() {
  const count = signal(0)
  const doubled = computed(() => count() * 2)

  return (
    <button onClick={() => count.update((n) => n + 1)}>
      {count()} / {doubled()}
    </button>
  )
}
```

The function runs once, like a constructor. When a signal changes, only the text, attribute or effect that read it changes. There is no change detection to configure.

To try it in a new app:

```bash
npm create @pyreon/zero@latest my-app
```

## Components and state

`signal`, `computed`, `effect` and `watch` come from `@pyreon/reactivity`, the rest from `@pyreon/core`.

| Angular | Pyreon | |
| --- | --- | --- |
| `signal`, `computed` | the same | `count()`, `count.set(1)`, `count.update(fn)` |
| `effect(fn)` | `effect(fn)` | It runs at once, and also during server rendering. It may return a cleanup. |
| `linkedSignal` | `signal` and `watch` | |
| `input()`, `@Input()` | `props.title` | Read it where you use it. Taking props apart reads them once. |
| `output()`, `@Output()` | a function in the props | `props.onSave?.(value)` |
| `model()` | a value and a function in the props | `value={name()} onChange={(value) => name.set(value)}` |
| `viewChild()` | `createRef()` | `ref={field}`, then `field.current` |
| `afterNextRender`, `ngAfterViewInit` | `onMount` | It runs once, in the browser, when the elements of the component are in the page. [Focus and measure there](/docs/core#focus-and-measure). |
| `ngOnDestroy`, `DestroyRef` | `onUnmount` | Or return a cleanup from `onMount`. |
| A service, `inject()` | a module that exports signals, or [`@pyreon/store`](/docs/store) | For a value that belongs to one part of the page, use `provide` and `useContext`. |

## Templates

```html
<!-- Angular -->
<button [class.active]="open()" (click)="toggle()">{{ label() }}</button>
@if (open()) { <p>Hello</p> }
@for (row of rows(); track row.id) { <li>{{ row.label }}</li> }
<input [(ngModel)]="name" />
```

```tsx
// Pyreon
import { For, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export function Example() {
  const open = signal(false)
  const name = signal('')
  const rows = signal([{ id: 1, label: 'One' }])

  return (
    <div>
      <button class={{ active: open() }} onClick={() => open.set(!open())}>
        {open() ? 'Close' : 'Open'}
      </button>
      <Show when={open()}>
        <p>Hello</p>
      </Show>
      <ul>
        <For each={rows()} by={(row) => row.id}>
          {(row) => <li>{row.label}</li>}
        </For>
      </ul>
      <input value={name()} onInput={(event) => name.set(event.currentTarget.value)} />
    </div>
  )
}
```

| Angular | Pyreon |
| --- | --- |
| `{{ label() }}` | `{label()}` |
| `[title]="text()"` | `title={text()}` |
| `(click)="save()"` | `onClick={() => save()}` |
| `@if`, `@else`, `*ngIf` | `<Show when={open()} fallback={<Closed />}>`, or `{open() ? <A /> : <B />}` |
| `@for` with `track`, `*ngFor` | `<For each={rows()} by={(row) => row.id}>` |
| `@defer` | `lazy` with `<Suspense>` |
| `[(ngModel)]` | `value={name()}` and `onInput` |
| `<ng-content />` | `{props.children}` |
| A pipe | A function: `{formatDate(day())}` |
| `styles` of a component | CSS Modules, or [`@pyreon/styler`](/docs/styler) |

## RxJS

For the state of the page, signals do the job: `computed` replaces `combineLatest` and `map`, and an `effect` replaces a subscription that you have to end yourself. [`@pyreon/rx`](/docs/rx) has functions such as `filter`, `groupBy`, `debounce` and `throttle` that take a signal and return a new one.

A library that gives you an `Observable` still works. Write its values into a signal, and stop when the component goes away:

```tsx
import { onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { interval } from 'rxjs'

export function Seconds() {
  const seconds = signal(0)

  onMount(() => {
    const subscription = interval(1000).subscribe((n) => seconds.set(n + 1))

    return () => subscription.unsubscribe()
  })

  return <p>{seconds()} seconds</p>
}
```

## Libraries

| You use | Here |
| --- | --- |
| Angular CLI | `npm create @pyreon/zero@latest`, then `npm run dev` |
| `@angular/ssr` | [`@pyreon/zero`](/docs/zero): pages from files, server rendering, static pages, API routes |
| Angular Router | [`@pyreon/router`](/docs/router): included in Zero, with guards and loaders |
| `HttpClient`, interceptors | [`@pyreon/http`](/docs/http), with middleware |
| `resource`, `httpResource`, TanStack Query | [`@pyreon/query`](/docs/query) |
| Reactive forms, template-driven forms | [`@pyreon/form`](/docs/form) |
| NgRx, NgRx SignalStore | [`@pyreon/store`](/docs/store) |
| Angular CDK: drag and drop, virtual scrolling | [`@pyreon/dnd`](/docs/dnd), [`@pyreon/virtual`](/docs/virtual) |
| Angular CDK: accessibility | [`@pyreon/a11y`](/docs/a11y) |
| `@angular/localize`, ngx-translate | [`@pyreon/i18n`](/docs/i18n) |
| TestBed, Testing Library | `@pyreon/testing`, see [Testing](/docs/guides/testing) |

There is no compat layer for Angular, so moving an app means writing its components again. Code that has no Angular in it, such as types, calculations and calls to your API, can stay.

## Next

- [Quick start](/docs/getting-started): a first app
- [Reactivity rules](/docs/reactivity-rules): what follows a signal
- [State management](/docs/guides/state-management): where state can live
