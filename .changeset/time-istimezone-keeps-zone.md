---
'@pyreon/time': patch
---

`isTimeZone` keeps the zone it has just checked, so the usual "check the name, then convert" sequence builds the zone's `Intl.DateTimeFormat` once instead of twice (about 60-90 µs saved on the first conversion of a zone). The zone table stays bounded as before; unknown names are still not stored.
