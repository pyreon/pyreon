---
'@pyreon/zero': patch
---

The build cache for `?optimize` images no longer keeps wrong files.

- **A variant that fails to encode is not cached.** The build ships the original image for it and says so, as before. The next build now tries again. Before, the original stayed in the cache, and later builds shipped it without a warning.
- **The original has a file name of its own.** Browsers keep these files for a year, so visitors who loaded the original now get the variant after the next build.
- **A cut file is never cached.** When a build was killed or the disk was full while a variant was written, later builds shipped the cut image. Two containers that share a cache folder no longer write to the same temporary file.
- **Upgrading is enough.** Entries of earlier versions are not used, so the first build encodes every image once more. The image files get new names, so visitors who have a wrong file in their browser cache load the right one. You can delete `node_modules/.cache/pyreon-zero-images` to free the space of the old entries.
