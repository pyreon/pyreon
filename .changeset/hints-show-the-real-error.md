---
"@pyreon/atlas": patch
"@pyreon/cli": patch
"@pyreon/document": patch
"@pyreon/loom": patch
"@pyreon/mcp": patch
"@pyreon/zero": patch
---

"X is not installed" is said only when X is not installed. Before, every failure to load an optional package gave this message and an install command that did not help. Now the real error is shown, for example for a `sharp` whose binary is for another platform, a `docx` chunk that is gone after a deployment, or a package that Vite needs. When the package is missing, the original error is in `cause`.

In `zero`, a picture that `sharp` cannot draw was reported as "sharp not installed" too. A damaged favicon source or a wrong background of an OG image is now named together with the reason. The build goes on as before.

Upgrade: none
