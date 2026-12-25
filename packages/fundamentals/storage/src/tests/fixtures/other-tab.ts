/** Another tab signs the user out while `write` stores a value: its note is there already, the value comes next. */
export async function signedOutElsewhereDuring(write: () => unknown): Promise<void> {
  let notes = 0
  const storages = [localStorage, sessionStorage].map((storage) => ({ storage, setItem: storage.setItem }))
  const replace = (storage: Storage, setItem: Storage['setItem']): unknown => Object.defineProperty(storage, 'setItem', { configurable: true, value: setItem })
  for (const { storage, setItem } of storages) {
    replace(storage, (name, value) => {
      setItem.call(storage, name, value)
      if (!name.startsWith('pyreon:user-data:')) return
      notes++
      storages[0]!.setItem.call(localStorage, 'pyreon:reset', 'another tab, just now')
    })
  }
  try {
    await write()
  } finally {
    for (const { storage, setItem } of storages) replace(storage, setItem)
  }
  if (notes !== 1) throw new Error(`the write made ${notes} notes, not one`)
}
