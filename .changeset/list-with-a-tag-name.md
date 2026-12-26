---
'@pyreon/elements': patch
---

`List` and `Iterator` with a tag name as `component` make one element per item: `<List data={['Tea', 'Coffee']} component="li" />` renders `<li>Tea</li><li>Coffee</li>`. The name was printed as text. The fields of an object are its attributes, and `children` is its content (#5463).

Upgrade: none
