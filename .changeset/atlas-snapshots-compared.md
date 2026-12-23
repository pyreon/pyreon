---
'@pyreon/atlas': minor
---

`atlas verify-browser` counts a screenshot as unchanged only when it was compared with a stored baseline and no pixel differs.

**A plain `atlas verify-browser` in CI is red after this upgrade if the job stores no baselines.** It used to record them on every run, so no change could ever fail. Choose one:

- compare for real: record on `main` with `atlas verify-browser --update-snapshots`, keep `atlas-snapshots/` in the cache, and run `atlas verify-browser` on pull requests (the Atlas docs have the workflow);
- keep only reactive coverage and axe-core: `atlas verify-browser --no-snapshots`.

**With baselines stored by 0.59.1, record all of them once after the upgrade**, on a state you trust: `atlas verify-browser --update-snapshots`. 0.59.1 accepted small differences and kept the old image, so every component that changed a little since then fails now. If components load fonts or images from another origin, allow it first with `allowRequests`: requests to other origins are closed.

What changed:

- A scenario without a baseline is not compared: its `snapshot` check is a skip with the finding `baseline-missing`, and the summary names it. A run in which nothing could be compared exits 1.
- Baselines are written with `--update-snapshots` only. A comparing run writes none.
- Any pixel that differs fails the scenario, also one whose colour changed only a little, and one on a smoothed edge. The limit was one percent of the whole preview, more than all the text of a badge. `--max-diff-pixels <n>` allows that many pixels (default 0). Record the baselines on the same system that compares them.
- The terminal names each scenario that failed, with the number of pixels, and says what to look for when the component did not change: a date, a time or a random value.
- A stored baseline that cannot be read is a failure.
- A run without any scenario exits 1, as `atlas verify` does.
- Stored baselines that belong to no scenario any more are named.
- `--no-snapshots` takes no screenshots (coverage and axe-core only). Together with `--update-snapshots` it is an error.
- The summary reads `26 screenshot(s) compared, 0 visual diff(s)`. The finding code `baseline-created` is gone; `baseline-missing` and `baseline-updated` say what happened instead.
