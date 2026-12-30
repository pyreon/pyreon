---
"@pyreon/hooks": patch
---

On iOS and Android `useDatabase()` saves a change that fits on its own when the disk is full and a larger record waits: a record that is deleted to make room is gone for good. What fits into the room it leaves is saved with it. There must be room to write the file of the collection once more. Deleting a record that was never saved answers `true`. The web does the same.
