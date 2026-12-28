# Benchmarks

The programs behind the numbers in [`BENCHMARKS.md`](../../BENCHMARKS.md) and on the [benchmarks page](https://pyreon.dev/docs/benchmarks). Each one builds the same page with Pyreon and with other frameworks, and checks that every framework produced the right result before a time counts.

We wrote these benchmarks ourselves, so please check them: run them, read how your favourite framework is used in [`src/impl/`](./src/impl/), and tell us if it can do better.

## Run one

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/benchmark
bun run bench:fair
```

Close other programs first. A busy computer changes the result more than most frameworks do.

## Which program measures what

| Question | Command | File |
| --- | --- | --- |
| How fast are common changes to a table with 1,000 rows? | `bun run bench:fair` | [`bench-fair.ts`](./bench-fair.ts) |
| How does that change from 100 to 20,000 rows? | `bun run bench:crossover` | [`bench-crossover.ts`](./bench-crossover.ts) |
| How fast are other situations: deep trees, many effects, charts, flow diagrams, tables, long lists, page changes? | `bun run bench:scenarios` | [`bench-scenarios.ts`](./bench-scenarios.ts) |
| How long until a server-rendered table reacts to clicks? | `bun run bench:hydration` | [`bench-hydration.ts`](./bench-hydration.ts) |
| The same for an ordinary page of 320 components? | `bun run bench:apppage` | [`bench-apppage.ts`](./bench-apppage.ts) |
| How fast does the server render a page? | `bun run bench:ssr` | [`bench-ssr.ts`](./bench-ssr.ts) |
| How much JavaScript does the table app send? | `bun bench-bundle.ts` | [`bench-bundle.ts`](./bench-bundle.ts) |
| How much does each Pyreon library add, next to its best-known alternatives? | `bun run bench:lib-bundle` | [`bench-lib-bundle.ts`](./bench-lib-bundle.ts) |
| How much does one chart add? | `bun run bench:charts-bundle`, `bun run bench:charts-libs-bundle` | [`bench-charts-bundle.ts`](./bench-charts-bundle.ts), [`bench-charts-libs-bundle.ts`](./bench-charts-libs-bundle.ts) |

The speed programs run a production build in a real Chromium. Only `bench:ssr` runs without a browser.

For one situation, add its name: `bun bench-scenarios.ts --scenario tree`.

`bench-cli.ts` is a quick check without a real browser. Its numbers cannot be compared with the others, so please don't quote them.

## The other files

Files with `profile`, `tree` or `heap` in the name, and everything that starts with `probe-`, help us find out **why** something is slow. No published number comes from them.

Before you change a benchmark or quote a number, read the [measuring rules](../../.agents/guides/benchmarks/README.md).
