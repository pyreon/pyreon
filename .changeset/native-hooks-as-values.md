---
"@pyreon/native-compiler": minor
"@pyreon/http": patch
---

For iOS and Android, a hook of a device service (`usePayments`, `useShare`, …) and a request of `@pyreon/http` stop the build where they are used as a value, with the place and what to write:

- `[usePayments()]`, `show(usePayments())`, `usePayments().purchase('pro')`: declare it in the component, `const payments = usePayments()`.
- `run(listItems)`, `<Button onPress={listItems}>`, `let send = listItems`, `listItems.invalidate()`: native code has the calls of a request, `await listItems()`, `useQuery(() => listItems.query())` and `useMutation(listItems.mutation())`.

An app whose build warned that a request is used as a value stops now. Call the request at that place.

A request can have a second name in its file, exported or not: `export const send = ping`. Its calls lower as the ones of `ping`.
