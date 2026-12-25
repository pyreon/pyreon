---
'@pyreon/atlas': patch
---

In a monorepo, a component that imports a built package beside it now gets the code of that package. Atlas loaded its declaration file (`index.d.ts`), so every import was `undefined`, or the component was left out with `Failed to load url`. It reads `exports` for the root and for subpaths now, with conditions in conditions (`{ "import": { "types": …, "default": … } }`) and patterns (`"./*"`).
