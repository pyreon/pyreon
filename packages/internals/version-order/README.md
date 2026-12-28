# @pyreon/version-order

Private. The one comparison of versions in the published tools: `compareVersions` (semver.org, 11, prereleases included), `compareReleases` (without the prerelease) and `isVersion` (one whole version, no range).

A tool lists it in `devDependencies`; the build writes it into the tool's `lib/`.

`scripts/release-channel.ts` has a comparison of its own: it runs in the release job before any install, and it refuses text that is no version instead of reading it as `0`.
