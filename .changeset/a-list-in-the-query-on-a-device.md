---
"@pyreon/http": minor
"@pyreon/lathe": minor
"@pyreon/native-compiler": minor
"@pyreon/native-runtime-swift": minor
"@pyreon/native-runtime-kotlin": minor
---

iOS and Android read the `queryStyle` of an endpoint for an array: with `explode: false` its values are one entry (`ids=1%2C2`), as on the web. Before, the option was named in a warning and the key was repeated. Lathe writes `queryStyle` on the endpoints of a `.native.tsx` file too.
