---
'@pyreon/atlas': patch
---

Atlas passes a component that calls `notFound()` and shows its own page for it with a `NotFoundBoundary`, in the component or in your `wrapper`. It failed before with `threw while mounted: Not Found`. A `notFound()` or a `redirect()` that nothing takes still fails the scenario.
