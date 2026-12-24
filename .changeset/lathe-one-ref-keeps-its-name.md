---
'@pyreon/lathe': patch
---

An `allOf` that adds nothing to one `$ref` is read as that reference: `allOf: [{ $ref: Expr }]`, also with a description, `nullable: true` or a bare `type: object` next to it, is typed `Expr` and keeps the name in every output. Fields of models that lead back to each other are fully typed. A merge that leads back to itself, or is large and used more than once, becomes a model named after its place (`NotArg`), and so does a large schema that several `$ref`s point to outside `components/schemas`. A limit next to an `allOf` (`maxLength`, `enum`, `minItems`) applies, as it does inside one. The output and the reading time grow with the size of the spec.

Upgrade: manual — run `lathe generate` again. Clients then check limits written next to an `allOf`. Fields that were inline objects can now name their model, with the same fields. A bare `type: object` next to a `$ref` no longer types the object as open to other keys; write `additionalProperties: true` there if it is open.
