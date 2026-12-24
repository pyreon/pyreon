---
'@pyreon/react-compat': patch
'@pyreon/preact-compat': patch
---

`import React from 'react'`, `import ReactDOM from 'react-dom'` (also from `react-dom/client`) and `import React from 'preact/compat'` work in compat mode. Libraries that import React this way build and run on the React layer, for example zustand, Jotai, SWR and React Hook Form.
