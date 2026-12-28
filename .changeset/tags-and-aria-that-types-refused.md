---
'@pyreon/coolgrid': patch
'@pyreon/elements': patch
'@pyreon/config': patch
---

TypeScript accepts what already worked at run time:

- `component` of `<Container>`, `<Row>` and `<Col>`, and `rowComponent` and `colComponent`, take a tag name: `<Container component="main">`.
- The `trigger` function of `<Overlay>` gets `aria-expanded`, `aria-haspopup` and `aria-describedby`, and the content function gets `role`, `id` and `aria-modal`.
- The `atlas` section of `defineConfig()` has every setting that Atlas reads. `alias`, `allowRequests`, `browserOnly`, `extensions`, `ignore`, `matrix` and `parts` were missing.
