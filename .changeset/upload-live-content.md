---
'@pyreon/upload': patch
---

The content of `<FileDrop>` and `<FilePicker>` follows what it reads.

`<FileDrop>{busy() ? 'uploading' : 'drop'}</FileDrop>` and `<FileDrop>{(s) => (s.isOver() ? 'release' : 'drop')}</FileDrop>` stayed at their first text.

The drag state also ends when the pointer leaves after the content under it was replaced. The replaced element's `dragleave` never reaches the zone, so a count of enters and leaves stayed above zero and the zone stayed "over".
