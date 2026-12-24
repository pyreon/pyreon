---
'@pyreon/lathe': patch
---

Native modules stay in proportion to the spec. An inline object in a union, list or map model that leads back to the model, or is large and used more than once, becomes a model named after what tells it apart (`Filter: oneOf [{ and: Filter[] }, …]` gives `FilterAnd`), in every output. With `validator: 'zod'`, a native schema that would hold more than 10,000 types with the models it refers to nested in it names those models instead, and the new note `native-large-schema` lists them. A union, list or map model that would still be written out with more than 100,000 types stops `lathe generate` with its name.

Upgrade: manual — run `lathe generate` again. Objects inside a recursive union can now have a name of their own, with the same fields.
