---
'@pyreon/rich-text': patch
'@pyreon/validate': patch
---

Two entries have their right types in an app installed from npm. `editor.chain()?.toggleBold()` and the other commands of TipTap's StarterKit were an error ("Property 'toggleBold' does not exist"), because the types of `@pyreon/rich-text` did not import the package that adds them. Every call of `toJsonSchema` from `@pyreon/validate/json-schema` was an error ("Types have separate declarations of a private property"), because that entry had a second copy of the schema class. The code that runs is the same as before.
