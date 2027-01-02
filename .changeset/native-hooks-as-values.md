---
"@pyreon/native-compiler": minor
"@pyreon/http": patch
---

For iOS and Android, a hook that is called inside other code, and a request of `@pyreon/http` that is used as a value, stop the build with what to write:

- `[usePayments()]`, `show(useParams())`, `useToggle(true).toggle()`: declare it in the component, `const payments = usePayments()`. This holds for the device services and for every hook of a package that native code has (`useStorage`, `useQuery`, `useForm`, …).
- `const off = useHotkey('mod+s', save)`: a hook that gives nothing is a statement of the component, `useHotkey('mod+s', save)`.
- `run(listItems)`, `<Button onPress={listItems}>`, `let send = listItems`, `listItems.invalidate()`: native code has the calls of a request, `await listItems()`, `useQuery(() => listItems.query())` and `useMutation(listItems.mutation())`.

A request can have a second name in its file, exported or not: `export const send = ping`. Its calls lower as the ones of `ping`.

Upgrade: manual — a build that warned that a request is used as a value stops now. Call the request at that place.
