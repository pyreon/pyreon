---
'@pyreon/lathe': minor
---

Models that lead back to each other no longer multiply in native modules. An inline object in a union, list or map model that leads back to the model, or is large and used more than once, becomes a model named after what tells it apart (`Filter: oneOf [{ and: Filter[] }, …]` gives `FilterAnd`), in every output. With `validator: 'zod'`, a native schema that would hold more than 10,000 types with the models it refers to nested in it names those models instead, and the new note `native-large-schema` lists what does. Below that limit a `zod` schema stays nested, as before, so the module can still be much larger than the spec: six unions that all lead to each other, each the response and the request body of an operation, give 49 MB. A union, list or map model of a native module that would still be written out with more than 100,000 types stops `lathe generate` with its name.

The notes `native-large-schema` and `native-free-form-json` name only what a native module holds, so a run without the `client` and `queries` plugins has neither.

Upgrade: manual — run `lathe generate` again. Objects inside a recursive union can now have a name of their own, with the same fields.
