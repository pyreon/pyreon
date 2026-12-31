---
"@pyreon/native-compiler": patch
---

A component that starts its state with a prop and also takes a function (`function Field(props: { value: string; onSave: () => void }) { const text = signal(props.value) … }`) builds for iOS.
