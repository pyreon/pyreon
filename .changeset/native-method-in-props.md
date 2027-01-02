---
"@pyreon/native-compiler": patch
---

A function prop written as a method, `props: { send(text: string): void }`, is the same on iOS and Android as `send: (text: string) => void`. It was left out of the component without a message, and its call stayed in the code, so the native build failed. That holds for an interface or a type with a name too, also through `Readonly<FormProps>` or `type Props = FormProps`.

Of a prop with several signatures the first one is used, and the compiler says so with a warning.

Upgrade: none.
