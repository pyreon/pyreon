---
"@pyreon/atlas": minor
---

Atlas runs the components of a project with `pyreon({ compat })` on the same layer as the app (#5468): `scan`, `verify`, `verify-browser`, `dev` and `build` take the option from the Vite config. Before, the hooks of the original library ran outside of it and failed.

```bash
cd my-react-app   # vite.config.ts: plugins: [pyreon({ compat: 'react' })]
atlas verify
# before: Cannot read properties of null (reading 'useState')
```

`scan` and `verify` say when the Vite config of a project does not load, and what is then missing: its aliases and its layer. In a workspace they also name the packages with another layer than the run: one run has one layer, so run `atlas verify` in each of them.
