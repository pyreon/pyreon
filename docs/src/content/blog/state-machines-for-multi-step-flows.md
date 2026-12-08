---
title: "State machines for multi-step UI flows: uploads with retries, wizards, checkout"
description: "When a state machine beats a pile of booleans, and how to build a file upload with retries, backoff and cancel that can never reach an impossible state."
date: 2027-01-09
slug: state-machines-for-multi-step-flows
tags: [javascript, statemachines, frontend, typescript]
cover: /blog/covers/state-machines-for-multi-step-flows.png
---

Use a state machine when a flow has steps that exclude each other and events that only make sense in some of them: an upload is idle, uploading, waiting to retry, failed or done, never two at once, and "Cancel" means nothing once it is done. Booleans (`isUploading`, `hasError`, `isDone`) let the code reach combinations that are impossible in the product, and every handler has to re-check them. A machine lists the states and, per state, which events move where; anything else is ignored. This post shows the decision rule, then builds an upload with automatic retries, exponential backoff and cancel using `@pyreon/machine`, including the two bugs machines do not prevent on their own: results that arrive after the user moved on, and resources that outlive their state.

## When does a machine beat booleans?

| Your flow has… | Use |
| --- | --- |
| One on/off value | A boolean signal |
| Several independent flags (sidebar open, dark mode) | Separate signals; they really are independent |
| Two or more flags that must never be true together | A machine |
| Buttons valid only in some steps (Back, Cancel, Retry) | A machine; `can(event)` drives `disabled` |
| Async work with cancel, retry or timeout | A machine, plus cancellation on exit |
| Branching on data when entering a step ("empty cart → go back") | A machine with eventless (`always`) transitions |

Machines hold **which step you are in**. Data (the file, progress, the error message, form values) stays in ordinary signals next to it. Putting progress into the machine as a self-transition is a trap covered below.

## The upload machine

Six states. `failed` decides on entry whether to wait and retry automatically or stop and wait for the user:

```ts
// upload.ts
import { createMachine } from '@pyreon/machine'
import { signal } from '@pyreon/reactivity'

export class UploadError extends Error {
  retryable: boolean
  constructor(message: string, retryable: boolean) {
    super(message)
    this.retryable = retryable
  }
}

export type Transport = (
  file: File,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
) => Promise<string>

// XMLHttpRequest, because fetch does not report upload progress.
export const xhrTransport: Transport = (file, abortSignal, onProgress) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/uploads')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () =>
      xhr.status < 300
        ? resolve(xhr.responseText)
        : reject(new UploadError(`Server answered ${xhr.status}`, xhr.status >= 500))
    xhr.onerror = () => reject(new UploadError('Network error', true))
    xhr.onabort = () => reject(new UploadError('Cancelled', false))
    abortSignal.addEventListener('abort', () => xhr.abort(), { once: true })
    const body = new FormData()
    body.append('file', file)
    xhr.send(body)
  })

const MAX_ATTEMPTS = 3

export function createUpload(transport: Transport) {
  const file = signal<File | null>(null)
  const progress = signal(0)
  const attempts = signal(0)
  const retryable = signal(false)
  const error = signal('')
  const url = signal('')

  const upload = createMachine({
    initial: 'idle',
    states: {
      idle: { on: { SELECT: 'ready' } },
      ready: { on: { START: 'uploading', CLEAR: 'idle' } },
      uploading: { on: { DONE: 'done', FAIL: 'failed', CANCEL: 'ready' } },
      failed: {
        // Checked the moment `failed` is entered: retry automatically, or stay here.
        always: [{ target: 'waiting', guard: () => retryable() && attempts() < MAX_ATTEMPTS }],
        on: { RETRY: 'uploading', CLEAR: 'idle' },
      },
      waiting: { on: { WAKE: 'uploading', CANCEL: 'ready' } },
      done: { final: true, on: { CLEAR: 'idle' } },
    },
  })

  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  upload.onEnter('uploading', () => {
    const f = file.peek()
    if (!f) return
    attempts.update((n) => n + 1)
    progress.set(0)
    const mine = new AbortController()
    controller = mine
    transport(f, mine.signal, (p) => progress.set(p))
      .then((location) => {
        if (mine.signal.aborted) return // this attempt was left behind
        url.set(location)
        upload.send('DONE')
      })
      .catch((e: unknown) => {
        if (mine.signal.aborted) return
        error.set(e instanceof Error ? e.message : String(e))
        retryable.set(e instanceof UploadError && e.retryable)
        upload.send('FAIL')
      })
  })
  upload.onExit('uploading', () => controller?.abort())

  upload.onEnter('waiting', () => {
    timer = setTimeout(() => upload.send('WAKE'), 1000 * 2 ** (attempts.peek() - 1))
  })
  upload.onExit('waiting', () => clearTimeout(timer))

  return {
    upload,
    file,
    progress,
    attempts,
    error,
    url,
    select(f: File) {
      if (!upload.matches('idle')) upload.send('CLEAR')
      file.set(f)
      attempts.set(0)
      upload.send('SELECT')
    },
    start: () => upload.send('START'),
    cancel: () => upload.send('CANCEL'),
    retry() {
      attempts.set(0)
      upload.send('RETRY')
    },
    dispose() {
      controller?.abort()
      clearTimeout(timer)
      upload.dispose()
    },
  }
}
```

What each rule buys:

- **Only retry what can succeed.** A 413 (too large) or 415 (wrong type) fails the same way every time, so `retryable` is set only for network errors and 5xx. The `always` guard on `failed` reads it with the attempt count: up to three attempts, waiting 1 s, then 2 s.
- **Every attempt owns an `AbortController`, and `onExit('uploading')` aborts it.** Leaving `uploading` for any reason (cancel, failure, success) ends that attempt. The `if (mine.signal.aborted) return` lines make a late result from an abandoned attempt do nothing.
- **The backoff timer belongs to `waiting`.** It starts in `onEnter` and is cleared in `onExit`, so cancelling during the wait cannot fire a `WAKE` later.
- **Invalid events are ignored.** `CANCEL` while `done` or `START` while `uploading` do nothing, so a double click cannot start two uploads.

## Rendering states

```tsx
import { Match, Switch, onUnmount } from '@pyreon/core'
import { createUpload, xhrTransport } from './upload'

export function Uploader() {
  const u = createUpload(xhrTransport)
  onUnmount(() => u.dispose())

  return (
    <div class="uploader">
      <input
        type="file"
        disabled={u.upload.matches('uploading', 'waiting')}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          if (f) u.select(f)
        }}
      />
      <Switch>
        <Match when={() => u.upload.matches('ready')}>
          <button type="button" onClick={u.start}>
            Upload {u.file()?.name}
          </button>
        </Match>
        <Match when={() => u.upload.matches('uploading')}>
          <progress max={1} value={u.progress()} />
          <button type="button" onClick={u.cancel}>
            Cancel
          </button>
        </Match>
        <Match when={() => u.upload.matches('waiting')}>
          <p role="status">
            Connection problem. Retrying, attempt {u.attempts() + 1} of 3.
          </p>
          <button type="button" onClick={u.cancel}>
            Cancel
          </button>
        </Match>
        <Match when={() => u.upload.matches('failed')}>
          <p role="alert">Upload failed: {u.error()}</p>
          <button type="button" onClick={() => u.retry()}>
            Try again
          </button>
        </Match>
        <Match when={() => u.upload.matches('done')}>
          <p>
            Uploaded <a href={u.url()}>{u.file()?.name}</a>
          </p>
        </Match>
      </Switch>
    </div>
  )
}
```

`matches()` and the machine itself are reactive reads, so each branch swaps when the state changes. One more property matters for rendering: an event and the `always` cascade it triggers settle in one batch, so the UI never shows the transient `failed` between `uploading` and `waiting`. `onEnter` and `onExit` still fire for every step.

## Which bugs does a machine not prevent?

**Stale results.** The machine ignores `DONE` while in `ready`, which hides the problem after a cancel, but not after a quick retry: an old attempt that resolves while a new one is `uploading` sends a `DONE` the machine accepts. Tie each async task to the state it started in (an `AbortController` or an attempt id) and drop results from tasks that are no longer current.

**Self-transitions re-enter.** `uploading: { on: { PROGRESS: 'uploading' } }` looks harmless, but a transition to the same state runs `onExit('uploading')` and `onEnter('uploading')` again, which here would abort the upload and start a new one on every progress event. Keep progress in a signal; reserve transitions for changes of step.

**`reset()` skips exit hooks.** `machine.reset()` sets the initial state directly and does not run `onExit` for the state you were in, so a timer or request started in `onEnter` keeps running. Clean up first, as `dispose()` does, or send an event that leaves the state normally.

**Sending from inside a listener is queued.** A `send()` inside `onEnter` runs after the current transition and all its listeners finish, not in the middle of it. That is what you want; it also means `send()` returns the state before the queued event, so do not read its return value there.

## Wizards and checkout: branch on entry

A checkout that must re-check its preconditions every time the user comes back to it is a transient state with `always` transitions:

```ts
import { createMachine } from '@pyreon/machine'
import { signal } from '@pyreon/reactivity'

export const cartCount = signal(0)
export const signedIn = signal(false)

export const checkout = createMachine({
  initial: 'checking',
  states: {
    checking: {
      always: [
        { target: 'empty', guard: () => cartCount() === 0 },
        { target: 'signIn', guard: () => !signedIn() },
        'address',
      ],
    },
    empty: { on: { ADDED: 'checking' } },
    signIn: { on: { SIGNED_IN: 'checking' } },
    address: { on: { NEXT: 'payment' } },
    payment: { on: { BACK: 'address', PAY: 'paying' } },
    paying: { on: { PAID: 'confirmed', DECLINED: 'payment' } },
    confirmed: { final: true },
  },
})
```

The step buttons follow the machine: `disabled={!checkout.can('BACK')}` turns Back off in states that have no `BACK`, and `checkout.nextEvents()` lists what is possible from here. Event and state names are inferred from the definition, so `checkout.send('PAYY')` is a type error.

## Checklist

- [ ] Steps that exclude each other are machine states, not booleans.
- [ ] Data lives in signals beside the machine; no self-transitions for progress.
- [ ] Every async task started in `onEnter` is cancelled in `onExit` and ignores its own late result.
- [ ] Timers belong to a state and are cleared on exit.
- [ ] Retries apply only to failures that can succeed, with a limit and backoff.
- [ ] Buttons use `can(event)`; impossible events are left undefined, not guarded in handlers.
- [ ] `dispose()` (or explicit cleanup) runs before `reset()` and on unmount.

Guards with payloads, final states, `onDone` and the full API are on the [machine docs page](https://pyreon.dev/docs/machine). Try it in a project: `npm create @pyreon/zero@latest`.
