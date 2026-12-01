// @ts-nocheck — PMTC handles typing; see RouterApp.tsx.
// The router demo's /offline page: database durability, `useOnline`, a persisted `useStorage` signal and a field read
// through a database record. Moved out of RouterApp.tsx to keep that file under the readable size limit.

import { onMount } from '@pyreon/core'
import { state as plainState } from '@pyreon/core/plain'
import { useDatabase, useOnline } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'
import { useNavigate } from '@pyreon/router'
import { useStorage } from '@pyreon/storage'

export function OfflinePage() {
  const navigate = useNavigate()
  // Offline/sync row — the OFFLINE-FIRST half, which is the part a real app
  // depends on and which sat at R2 (compiles, never run) while the row read
  // 0.0. Two independent claims, because neither alone is "works offline":
  //
  //   DURABILITY — a record written now must still be there after the process
  //   dies. The mounted read seeds the status from the DATABASE, so a value
  //   rendered after a relaunch can only have come off disk.
  //
  //   CONNECTIVITY — `useOnline()` must report the device's real state, so an
  //   app can tell "no data yet" from "no network". Android drives this as a
  //   live FLIP (radios off -> on) on one device; the iOS simulator has no
  //   supported per-app network toggle, so that half is disclosed, not faked.
  //
  // Writing this page is also what surfaced the `if (db.get(...))` gap: the
  // presence check below — read a row, branch on whether it exists — compiled
  // on NEITHER target until `database.get` joined SERVICE_METHOD_RETURNS.
  const net = useOnline()
  const db = useDatabase()
  // The key-value third of the storage row: a persisted SIGNAL. After a
  // process death its rendered value can only have come off the platform's
  // kv store (Android `FileStorageBackend`, iOS `UserDefaults`).
  const kv = useStorage('router-demo:kv', 'unset')
  let noteCount = plainState<number>(0)
  let state = plainState<string>('empty')
  // A field read THROUGH the record (`found.fields.body`): natively the field bag is a dictionary / map, and this dot
  // path was emitted verbatim and failed both builds with no warning. It now lowers to a subscript.
  let noteBody = plainState<string>('none')
  onMount(() => {
    noteCount = db.count('notes')
    const found = db.get('notes', 'n1')
    if (found) {
      state = 'restored'
      noteBody = found.fields.body
    }
  })
  return (
    <Stack gap={3} padding={4} data-testid="offline-page">
      <Text>Offline</Text>
      <Text data-testid="net-status">Online: {net.isOnline}</Text>
      <Text data-testid="note-count">Notes: {noteCount}</Text>
      <Text data-testid="note-state">State: {state}</Text>
      <Text data-testid="kv-value">KV: {kv()}</Text>
      <Text data-testid="note-body">Body: {noteBody}</Text>
      <Button
        onPress={() => {
          db.insert('notes', { id: 'n1', fields: { body: 'written-offline' } })
          noteCount = db.count('notes')
          state = 'written'
          const saved = db.get('notes', 'n1')
          if (saved) {
            noteBody = saved.fields.body
          }
        }}
        data-testid="write-note"
      >
        Write Note
      </Button>
      <Button onPress={() => kv.set('kv-saved')} data-testid="kv-save">
        Save KV
      </Button>
      <Button
        onPress={() => {
          db.delete('notes', 'n1')
          noteCount = db.count('notes')
          state = 'cleared'
          noteBody = 'none'
        }}
        data-testid="clear-note"
      >
        Clear Note
      </Button>
      <Button onPress={() => navigate('/')}>Back to Home</Button>
    </Stack>
  )
}
