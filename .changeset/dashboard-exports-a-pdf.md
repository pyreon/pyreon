---
"@pyreon/create-zero": patch
---

The dashboard starter installs `pdfmake`, so "Export to PDF" on an invoice gives a file. `@pyreon/document` declares pdfmake as an optional peer, which no install adds. In a project made before this, run `npm install pdfmake` (or the same with your package manager).
