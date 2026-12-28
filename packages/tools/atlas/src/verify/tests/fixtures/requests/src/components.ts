/**
 * Components that talk to a server, each in one way: while they mount, or when
 * their button is pressed. Every request carries something secret in its query
 * or body, and none of it may show up in a finding.
 *
 * While one waits for its answer its text keeps changing, so a component that
 * never gets one is never still, and `atlas verify-browser` says so.
 *
 * Plain `h()` and no JSX on purpose: the fixture is loaded by the workbench's
 * Vite and by the scan with whatever JSX config the host has.
 */
import { h, onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { API } from './api'

type Node = ReturnType<typeof h>

interface Status {
  text: () => string
  wait: () => void
  stop: () => void
  done: (text: string) => void
}

function status(): Status {
  const text = signal('Ready')
  let timer: ReturnType<typeof setInterval> | undefined
  const stop = (): void => clearInterval(timer)

  return {
    text: () => text(),
    stop,
    wait: () => {
      let ticks = 0
      timer = setInterval(() => text.set(`Waiting ${++ticks}`), 20)
    },
    done: (last) => {
      stop()
      text.set(last)
    },
  }
}

/** Starts when it mounts; what `start` returns ends it with the component. */
function live(start: (s: Status) => (() => void) | void): Node {
  const s = status()
  onMount(() => {
    s.wait()
    const end = start(s)
    return () => {
      s.stop()
      end?.()
    }
  })

  return h('p', null, () => s.text())
}

/** Starts when it is pressed. */
function button(label: string, press: (s: Status) => void): Node {
  const s = status()
  return h('button', { type: 'button', 'aria-label': label, onClick: () => press(s) }, () =>
    s.text(),
  )
}

const settled = (s: Status): [(r: Response) => void, (e: Error) => void] => [
  (r) => s.done(`Answered ${r.status}`),
  (e) => s.done(e.message),
]

/** Loads its data when it mounts. */
export function LoadsOnMount(): Node {
  return live((s) => void fetch(`${API}/items?token=secret`).then(...settled(s)))
}

export function PostsOnClick(): Node {
  return button(
    'Pay',
    (s) =>
      void fetch(`${API}/pay?token=secret`, { method: 'POST', body: 'secret' }).then(...settled(s)),
  )
}

/** Never handles the failure. */
export function CarelessPost(): Node {
  return button(
    'Delete',
    (s) => void fetch(`${API}/careless`, { method: 'DELETE' }).then(() => s.done('Deleted')),
  )
}

export function BeaconOnClick(): Node {
  return button('Track', (s) =>
    s.done(`Queued ${navigator.sendBeacon(`${API}/beacon?token=secret`, 'secret')}`),
  )
}

export function XhrOnClick(): Node {
  return button('Upload', (s) => {
    const request = new XMLHttpRequest()
    request.open('PUT', `${API}/upload?token=secret`)
    request.onload = () => s.done(`Answered ${request.status}`)
    request.onerror = () => s.done('Offline')
    request.send('secret')
  })
}

/**
 * Lets go of the component at once, but waits for the connection: a socket that
 * is closed while it connects never reaches the server, which has to count it.
 */
function hangUp(socket: WebSocket): void {
  socket.onerror = socket.onclose = null
  socket.onopen = () => socket.close()
  if (socket.readyState === WebSocket.OPEN) socket.close()
}

export function SocketOnMount(): Node {
  return live((s) => {
    const socket = new WebSocket(`${API.replace('http', 'ws')}/live?token=secret`)
    let failed = ''
    socket.onopen = () => s.done('Connected')
    socket.onerror = () => (failed = 'error')
    socket.onclose = () => s.done(`Closed after ${failed}`)

    return () => hangUp(socket)
  })
}

/** Reads and writes its own origin. */
export function OwnOrigin(): Node {
  const save = (): Promise<Response> =>
    fetch('/api/save?token=secret', { method: 'POST', body: 'secret' })

  return live(
    (s) =>
      void fetch('/own?token=secret')
        .then(save, save)
        .then(...settled(s)),
  )
}

/** Its module asks once and keeps the promise: only the very first mount sends anything. */
let session: Promise<string> | undefined

export function CachedOnMount(): Node {
  return live((s) => {
    session ??= fetch(`${API}/session`).then(
      () => 'Signed in',
      () => 'Signed out',
    )
    void session.then(s.done)
  })
}
