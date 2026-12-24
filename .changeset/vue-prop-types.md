---
'@pyreon/vue-compat': patch
---

`setup` knows the types of its props from the `props` option, as in Vue. `props.label` was `unknown` for `props: { label: { type: String, required: true } }`, so `h('button', null, props.label)` did not type-check.

- It holds for every form: a constructor, a list of them, `PropType<T>`, with and without `required` and `default`, and a list of names.
- `PropType` can be given to a function and to a list: `Function as PropType<() => void>`, `[String, Number] as PropType<Id>`.
- `ExtractPropTypes` gives the types that Vue gives, and `ExtractPublicPropTypes` is new.
- An `interface` can describe the props: `defineComponent<ButtonProps>(…)`.
- `null` in a list of types allows `null`, also for a required prop. In development, `type: [String, null]` threw for a value of another type.
