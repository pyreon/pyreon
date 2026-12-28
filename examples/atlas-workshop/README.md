# Component workshop

A small component library, shown and checked with [Atlas](https://pyreon.dev/docs/atlas). You pick a component, change its props with controls, and see it in different themes, sizes and languages.

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/atlas-workshop
bun run dev     # opens the workshop
bun run scan    # finds the components and tests each one
```

`scan` finds the components in `src/`, works out useful combinations of their props, renders each one and tells you what fails.

## Read it in this order

1. **[`src/components/index.tsx`](./src/components/index.tsx)**: ordinary components with typed props. Atlas makes the controls from the types: a list of allowed words becomes a menu, a number becomes a number field.
2. **[`atlas.config.ts`](./atlas.config.ts)**: what Atlas cannot know by itself. The theme, the providers around each component, and one scenario that clicks a button three times.
3. **[`src/components/GuardedDelete.tsx`](./src/components/GuardedDelete.tsx)**: a button that depends on a permission. The Roles panel shows which one.
4. **[`src/components/Chip.tsx`](./src/components/Chip.tsx)**: a [rocketstyle](https://pyreon.dev/docs/rocketstyle) component. Its variants appear as a matrix.
5. **[`src/Workshop.tsx`](./src/Workshop.tsx)**: the workbench on a page of your own app.

## Tests

`bun run test:e2e:atlas`, `test:e2e:atlas-dev` and `test:e2e:atlas-build` from the repository root cover the page, `atlas dev` and `atlas build`.
