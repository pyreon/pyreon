---
'@pyreon/native-compiler': patch
---

On iOS, an `<Image>` with a `width` or `height` and `fit="cover"` (the default) or `fit="none"` is now clipped to its frame. Before, a cover image whose aspect ratio differed from its frame drew past the frame and over neighbouring views, while web and Android both cropped.
