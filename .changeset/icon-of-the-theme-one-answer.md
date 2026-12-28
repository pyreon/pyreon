---
"@pyreon/zero": patch
---

The icon links of `<Meta favicon={{ source, darkSource }}>` get the same `media` wherever `<ColorModeToggle>` stands on the page. With the toggle after `<Meta>` and no chosen theme, the icon followed the system only as long as the toggle was on the page.

Upgrade: none
