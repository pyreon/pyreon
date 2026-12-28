Explain or check the state of a release. Releases are automated; never push to `main` and never publish by hand.

How a release happens:

1. Merged PRs carry `.changeset/*.md` files (all packages share one version — the fixed group in `.changeset/config.json`).
2. `.github/workflows/release.yml` runs on changeset activity on `main` and keeps a "chore: version packages" PR up to date.
3. The user merges that PR. The same workflow then runs `bun run release` (`scripts/release.ts`): it tags the version, `release-native.yml` publishes the native compiler binaries, and when npm has all of them the JavaScript packages follow. The GitHub Release comes last. `post-publish-smoke.yml` then installs the published packages from npm in a clean directory and builds, serves and hydrates the scaffolds.

Steps for this command:

1. Show pending changesets (`ls .changeset/*.md`) and the open version PR (`gh pr list --search "chore: version packages"`).
2. If $ARGUMENTS is a version, compare it with npm: `bun scripts/check-published-state.ts`, then prove the published scaffolds work from npm: `bun scripts/post-publish-smoke.ts --expect-version <version>` (the `Post-Publish Smoke` workflow runs the same after each release; `--tag rc` for a release candidate).
3. Report anything lagging and the fix from `.agents/guides/ci/README.md` ("Release").
4. Do not merge the version PR — the user does.

Release candidates (changesets pre mode, `.changeset/pre.json` present):

- Every version is `X-rc.N` and publishes to the `rc` dist-tag; `latest` stays on the last stable release. `check-published-state` compares against `rc`. Check with `npm view @pyreon/core dist-tags`.
- The Version PR is titled `chore: version packages (rc)`.
- The full runbook is in `.agents/guides/ci/README.md`, under "Release candidates and the 1.0 cut". In short:
  - **Enter:** one PR sets `APPROVED_MAJOR = '1.0.0'` in `scripts/major-release.ts`, runs `bun changeset pre enter rc` and adds one `'@pyreon/core': major` changeset.
  - **Iterate:** merge each Version PR to publish the next rc.
  - **Exit:** one PR runs `bun changeset pre exit` and sets the switch back to `null`. Merging the following Version PR publishes `1.0.0` to `latest`.
- If $ARGUMENTS asks to enter or exit, prepare that PR on a worktree branch and stop. The user merges it.
