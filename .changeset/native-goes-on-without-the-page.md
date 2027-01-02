---
"@pyreon/native-compiler": minor
"@pyreon/native-runtime-swift": minor
"@pyreon/native-runtime-kotlin": minor
"@pyreon/auth": minor
"@pyreon/query": minor
"@pyreon/hooks": minor
"@pyreon/http": patch
---

On iOS and Android, what a page has started goes on when the page leaves, as on the web.

- An `async` handler reaches its last line: `await save(…); toast.success('Saved')` says so wherever the user is by then. On Android it ended with the page.
- `onSuccess`, `onError` and `onSettled` of the `useMutation` options run without the page. The callbacks of one `mutate(…)` call and the state still belong to the page. On iOS, where a page stays below the one that covers it, those callbacks run only while it is on top.
- `onMount(async () => { await … })` goes on too.
- A mutation in flight ends when its user signs out, as on the web.
- `client.clear()` also ends the mutations of pages that are no longer there.

**Upgrade, iOS and Android:** a callback of the `useMutation` options that should only run while its page is there, a `router.back()` for example, belongs into the call: `save.mutate(values, { onSuccess: () => router.back() })`. In an `async` handler, what follows the `await` runs too. A mutation that signs the user out itself ends too, and an awaited `mutateAsync` throws: give it `perUser: false` when something has to run after it.
