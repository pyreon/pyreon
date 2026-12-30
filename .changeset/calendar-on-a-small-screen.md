---
"@pyreon/calendar": patch
---

The default look of the calendar on a phone and at the first hour:

- On a touch screen, the buttons of the toolbar and the events in the "+N more" list are 44 pixels high.
- In a month narrower than 560 pixels, "+N more" is 24 pixels high. It was lower than its own text. A week there is 16 pixels higher for it. `--pyreon-calendar-more-size` changes the height of that line.
- In the time grid, the first hour stands under its line, not on it, and that line is drawn once.
