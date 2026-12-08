---
'@pyreon/format': patch
---

`formatDuration` is up to 70× faster in V8 and about 5× faster in JavaScriptCore, with the same text. `Intl.DurationFormat.format` costs about 25 µs per call in V8; durations are now built from unit numbers and the locale's list separators wherever that gives exactly the native text (checked once per locale and style), and keep `Intl.DurationFormat` where CLDR defines them differently (Arabic, Hindi) or with `fractionalDigits`. Inline options objects also resolve faster: option objects are recognised through a small bounded ring instead of a `WeakMap` insert per call.
