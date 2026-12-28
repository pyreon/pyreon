---
"@pyreon/charts": minor
"@pyreon/native-runtime-swift": minor
"@pyreon/native-runtime-kotlin": minor
"@pyreon/native-compiler": patch
---

A `<GraphChart>` with the force layout spreads over its chart, on the web, iOS and Android. Its nodes were bunched in the middle, on 2 to 10 % of a large chart; now they take about half of it or more, in a small chart as in a large one, and keep off the edge.

- Nodes push each other away more strongly by default. A `repulsion` that you pass has the same meaning as before.
- `gravity` no longer depends on the size of the chart in pixels: one value gives the same picture in a chart of 300 px and of 1200 px.

Upgrade: manual — only for a `<GraphChart>` whose `graph` has a `repulsion` or a `gravity`. If they are there to spread the nodes, remove them. To keep a picture that you tuned with `repulsion`, multiply `gravity` (`0.05` when you pass none) by the side of the chart in px and divide by 3000: in a chart of 600 px, `0.5` becomes `0.1`, and none becomes `0.01`.
