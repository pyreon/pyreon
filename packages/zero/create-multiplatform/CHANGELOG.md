# @pyreon/create-multiplatform

## 0.64.0

No changes in this release.

## 0.63.0

No changes in this release.

## 0.62.0

No changes in this release.

## 0.61.1

No changes in this release.

## 0.61.0

No changes in this release.

## 0.60.1

No changes in this release.

## 0.60.0

No changes in this release.

## 0.59.1

### Patch Changes

- [#5551](https://github.com/pyreon/pyreon/pull/5551) [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New projects get updated Supabase and email integrations. **Upgrading the packages does not change a project you already have**: its files are yours. If you created it with `--integrations supabase` or `email`, follow the steps below.

  **What is new**

  - **Supabase**: a client belongs to one visitor. `src/lib/supabase.ts` exports `supabaseFor(request)`, which builds a client that queries as the visitor who sent the request, and `supabaseAuth()`, which builds one for a single auth call. `src/lib/db.ts` documents the row-level security its tables need, with starting policies.
  - **Signing out** ends the visitor's session at Supabase. It no longer needs `SUPABASE_SERVICE_ROLE_KEY`.
  - **Dashboard**: the pages load their rows on the server, in `.server.ts` loaders, and the `/app` layout's `middleware` checks the session before every page and its data.
  - **Email**: the welcome route exists only in development; a production build answers 404. Links in emails use the new `APP_URL` setting.
  - **Development**: with an integration, `vite.config.ts` gives server code the values in `.env.local`.
  - `.gitignore` covers every `.env` file and `.dev.vars`; `.env.example` stays tracked.
  - `--help`, usage errors and the comments in generated files show the scoped commands: `bun create @pyreon/zero` and `bun create @pyreon/multiplatform`.

  **Update an existing project**

  **Upgrade the `@pyreon/*` packages of your app to this release first.** Then create a fresh project next to yours, with the template and integrations you used, and copy files from it. In a monorepo project the paths are under `apps/web/`.

  ```bash
  npm create @pyreon/zero@latest reference -- --template dashboard --integrations supabase,email --yes
  ```

  With the Supabase integration:

  1. Copy `src/lib/supabase.ts` and `src/lib/visitor-token.ts`. The shared `supabase` export is gone.
  2. Change your own server code that imported it. `request` is the request being answered: `ctx.request` in a loader or an API route.

     | Before                                | After                                   |
     | ------------------------------------- | --------------------------------------- |
     | `supabase.from('invoices')`           | `supabaseFor(request).from('invoices')` |
     | `supabase.auth.signInWithPassword(…)` | `supabaseAuth().signInWithPassword(…)`  |

  3. On the `dashboard` template, also copy the files below. If you edited one, carry your edits over.
     - `src/lib/auth.ts`, `src/lib/db.ts`, `src/lib/models.ts`
     - `src/routes/app/_layout.tsx`
     - `src/routes/app/dashboard.tsx`, `users.tsx`, `invoices/index.tsx`, `invoices/[id].tsx`, and the `.server.ts` file next to each
     - If you created the project before 0.54.0: `src/lib/session-cookie.ts`, `credentials.ts` and `post-credentials.ts`, `src/routes/api/*.ts`, `src/routes/login.tsx` and `signup.tsx`
  4. For a page of your own that reads from `lib/db.ts`, move the call into a `.server.ts` loader next to the page and read it with `useLoaderData()`, as `users.tsx` does.
  5. Set up row-level security on `users` and `invoices`, in this order.

     First, give each invoice an owner. `on delete cascade` removes a visitor's invoices together with their account. Without it, an account that has invoices cannot be deleted.

     ```sql
     alter table public.invoices
       add column owner_id uuid default auth.uid()
         references auth.users (id) on delete cascade;
     -- set owner_id on the rows you already have, then:
     alter table public.invoices alter column owner_id set not null;
     ```

     Next, list the policies you already have, and drop the ones on these two tables that allow more than you want. Postgres allows a row if any one policy allows it, so a new policy does not narrow an old one.

     ```sql
     select tablename, policyname, roles, cmd, qual, with_check
     from pg_policies where schemaname = 'public';
     ```

     `qual` is the rule for reading and changing rows, `with_check` the rule for new values.

     Then run the statements from the comment in `src/lib/db.ts`, from the first `alter table … enable row level security` to the end. Skip the `create table` statements above them, because your tables exist.

     Visitors now see their own profile and their own invoices. `users.id` must be the visitor's id in `auth.users`. Write wider policies for anyone who should see more. Server code that uses the service role key must set `owner_id` itself when it inserts an invoice.

  With the email integration:

  1. Copy `src/lib/email.ts` and `src/routes/api/email/welcome.ts`.
  2. Set `APP_URL` in production to the public address of the app.
  3. If your production app called `/api/email/welcome`, call `sendEmail()` from your server code instead.

  With either integration, copy the `loadEnv` import and the block below the imports from `vite.config.ts`. The dev server then gives server code the values in `.env.local`. Only the dev server loads that file.

  In every project, add these lines to `.gitignore`. If a file with keys is already in git, run `git rm --cached` on it and replace the keys it holds.

  ```text
  .env*
  !.env.example
  .dev.vars
  ```

## 0.59.0

No changes in this release.

## 0.58.0

### Patch Changes

- [#5134](https://github.com/pyreon/pyreon/pull/5134) [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `--compat react|preact|vue|solid` projects get AI guidance that matches compat mode: a section saying the framework's hooks (or Vue/Solid API) work through `@pyreon/<x>-compat`, that `className` is renamed (React and Preact), how Pyreon primitives behave in compat JSX, and that Pyreon-style components need `nativeCompat()`. They no longer get "React hooks do not exist", "use `class`, not `className`" or the hot-reload promise. The text comes from the one shared source the other instruction files use.
  - The `monorepo` template writes `AGENTS.md`, `CLAUDE.md`, the editor rules and `.mcp.json` at the repository root, where assistants look, instead of `apps/web/`, with a section naming `apps/web` and the shared packages. The root `package.json` installs `@pyreon/mcp` (so `bunx @pyreon/mcp` runs the project's own server from the root) and gains a `doctor` script, since the guidance names it.

- [#5134](https://github.com/pyreon/pyreon/pull/5134) [`5e0251a`](https://github.com/pyreon/pyreon/commit/5e0251a98f1370fabd553caa6ed5ad5d82a00108) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hot reload keeps the value of top-level signals in your app's `.ts` / `.mts` / `.js` / `.mjs` modules too, not only in the files the plugin compiles. `export const count = signal(0)` in `src/stores/app.ts` used to reset on every edit of that file. In dev, such a module's top-level `signal(…)` declarations are rewritten like a component's, read from the AST: a type annotation (`const user: Signal<User | null> = signal(null)`), type arguments and several declarators per statement are kept, in `.ts` stores and now in components too (a typed binding in a `.tsx` reset before). A signal inside an object (`{ items: signal([]) }`) still resets: declare it at the top level. The module self-accepts (so its values are saved) and then invalidates, so every module that imports it re-executes against the new module and sees one signal. Only modules inside the Vite root that import `signal` from a Pyreon package and declare one at the top level are touched; dependencies, tests, config and declaration files, compat projects and production builds are not, and a file without `signal` costs one `includes` check. The guidance `create-zero` and `create-multiplatform` scaffold says so.

## 0.57.0

### Patch Changes

- [#5088](https://github.com/pyreon/pyreon/pull/5088) [`42d60d4`](https://github.com/pyreon/pyreon/commit/42d60d48fe198acb22e3575c7c779b4faf8c24ca) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What a project's AI assistant is told about Pyreon is now correct, complete and written once.

  - `@pyreon/mcp`: every tool has a title, a description written for an assistant choosing which tool to call, a description on each input, and read-only annotations (`readOnlyHint`, `openWorldHint: false`). `get_api` now finds a symbol documented under a combined entry (`get_api({ package: 'router', symbol: 'notFound' })` used to answer "not found"), ignores letter case and the `@pyreon/` scope, and suggests same-package matches first. Before, all 24 tools reached the client as bare names. The server now also sends `instructions` at connect time: the core rules (components run once, no early returns, never destructure props, `sig.set(v)`, `<For by>`) and which tool to call first.
  - `@pyreon/create-zero` and `@pyreon/create-multiplatform` render the rules in `AGENTS.md`, `CLAUDE.md`, Cursor and Copilot files from one shared source, so the two scaffolders no longer drift. The rules were corrected: the text no longer forbids "children as a function" beside a `<For>` render callback, no longer claims that signals survive a hot reload (top-level signals — and Plain Mode `state` — in the files Pyreon compiles do: `.tsx`, `.jsx`, `.pyreon`, and `.ts`/`.js` files importing `@pyreon/core/plain`; signals in other `.ts` modules and component state reset), and now covers early returns, captured signal reads, `when={() => …}`, `provide()` for context, the `useLoaderData()` accessor, `notFound()`, the `@pyreon/server/client` island import, Plain Mode and the MCP tools. Every example passes the `validate` detectors. A rule that imports from a package the project does not install is left out.
  - `.mcp.json` starts the project's own `@pyreon/mcp` with the package manager the scaffolder ran through (`bunx`, `npx`, `pnpm exec`, `yarn --silent run` on yarn 1, `yarn run` on yarn 2+) instead of `bunx` for everyone. Yarn 1 without `--silent` printed its banner into the server's stdout, which is the JSON-RPC channel. An unknown package manager (Deno, a direct run) now gets `npx`, which ships with Node, and its next steps say `npm`; `create-multiplatform` now installs `@pyreon/mcp` as a devDependency for it.
  - `create-zero`: `AGENTS.md` is generated by default (`--yes` and the prompt's preselection are now `mcp,claude,agents`), because Codex, Cursor, Copilot, Gemini and Aider read it; with both selected, `CLAUDE.md` is a one-line `@AGENTS.md` import instead of a second copy.
  - `create-zero` templates: the posts detail loader throws `notFound()` (with a new `_404.tsx` page) instead of `new Error`, types its data with `LoaderData<typeof loader>`; the blog and dashboard templates get a `_404.tsx` too; the Copilot file's hand-written quick-reference table is gone (it named packages the project might not install); the feature form spreads `register()` without `as any`, and the pasted theme scripts in `index.html` (which in the blog and dashboard read a key the ThemeToggle never writes) are replaced by `zero({ theme: true })`.

## 0.56.0

### Patch Changes

- [#4959](https://github.com/pyreon/pyreon/pull/4959) [`0d22010`](https://github.com/pyreon/pyreon/commit/0d22010e92bfaf3968904091ef8ebca17b959375) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A fresh multiplatform app builds warning-free on Android. The scaffold's `android/app/build.gradle.kts` adds the Pyreon source roots with `directories.addAll(...)` / `directories.add(...)` instead of `srcDir(...)`, which AGP 9 deprecates. The Kotlin sources every app compiles no longer warn: `@pyreon/native-runtime-kotlin` drops a redundant `toLong()` in the chart canvas, writes an invalid `Date` field as JSON `null` through the stable `JsonEncoder` API (other formats still get their own null, through one narrow opt-in), and reads the OkHttp response body in a form that compiles warning-free on both OkHttp 4.12 (apps scaffolded by create-multiplatform 0.52/0.53) and 5.x; `@pyreon/flow` draws quadratic edge segments with `Path.quadraticTo` (`quadraticBezierTo` is deprecated) and loses an always-true condition and a no-op elvis; `@pyreon/dnd` builds its drag-payload JSON format once instead of per drop. An existing app can make the same `srcDir` change in its own `android/app/build.gradle.kts`.

- [#4979](https://github.com/pyreon/pyreon/pull/4979) [`be651f6`](https://github.com/pyreon/pyreon/commit/be651f64a92dd297bec8c90b954b3b6851a9232d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A fresh clone of a scaffolded app now builds with one command ([#4963](https://github.com/pyreon/pyreon/issues/4963)). The Android module runs `pyreon-native wire` while Gradle configures it, before the Kotlin source set is read, so the first `gradle assembleDebug` (and an Android Studio sync, and the first build after installing a Pyreon package) compiles the co-located Kotlin of every installed package instead of only the base runtimes. It works offline and with the configuration cache, which `wire`'s output invalidates when a package is installed or removed. Node is found once per build without relying on the shell's PATH (`pyreon.node` in `android/gradle.properties`, else PATH, Homebrew, `/usr/local`, Volta, nvm, fnm), and the compile step uses that same node; a node older than 22 is skipped, and a named one that is too old stops with its path and version; the build scripts never call `npx` any more, so Xcode build phases and an Android Studio started from the Dock find `node` too (`NODE_BINARY` in `ios/.xcode.env.local` names it for Xcode). With no node at all an Android Studio sync reuses the last wiring with a warning; a missing install and a failed `wire` stop with a `[Pyreon]` message naming the fix. On iOS, `xcodegen generate` runs `scripts/build-ios.sh` first, so it works on a fresh clone, and an Xcode build whose project lists a different file set than it just staged (subfolders included: a new `.tsx`, a package installed or removed) stops with `cd ios && xcodegen generate` instead of failing on a missing type. The scaffold now pins AGP 9.5.1, the version the example apps build with (same Gradle 9.6 minimum). Apps scaffolded with 0.55 or earlier: see "Upgrading an app scaffolded with 0.55 or earlier" in the create-multiplatform docs.

- [#4987](https://github.com/pyreon/pyreon/pull/4987) [`639ef85`](https://github.com/pyreon/pyreon/commit/639ef85dc77e559481ea44b1f91fab105e7fdabd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useSecureStorage` secrets stay on the device ([#4981](https://github.com/pyreon/pyreon/issues/4981)).

  On iOS, `KeychainSecureBackend` stored every item with `kSecAttrAccessibleAfterFirstUnlock`, so an encrypted backup or a device-to-device transfer moved session and refresh tokens to another phone. New writes now use `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, which is still readable while the device is locked after the first unlock (background refresh and push handlers keep working) but is never restored onto another device and never synced to iCloud Keychain. This covers `useSecureStorage` and the `@pyreon/auth` session store.

  Items written by 0.55 and earlier are re-protected in place (`SecItemUpdate` of `kSecAttrAccessible`) the next time they are read or written. Nothing is deleted to change a class: an upgrade the Keychain refuses leaves the secret readable and is retried on the next access. A write now updates the item in place too, so a refused write no longer deletes the previous secret first.

  **Behaviour change.** After a restore or transfer to a new iPhone, users sign in again there. To keep the 0.55 behaviour, pass `useSecureStorage({ accessibility: 'afterFirstUnlock' })` and `useOidc({ …, sessionAccessibility: 'afterFirstUnlock' })` (in Swift, `KeychainSecureBackend(accessibility: .afterFirstUnlock)`).

  **The worse case: an encryption key for backed-up data.** An app that keeps the key of data that IS backed up (an encrypted database, end-to-end encryption keys) in `useSecureStorage` gets that data back after a restore or device transfer WITHOUT the key, and the data is permanently unreadable. Such an app must choose deliberately: `accessibility: 'afterFirstUnlock'` so the key travels with the backup, or exclude the encrypted data from backup too.

  **A class the Keychain refuses** is never reported as applied: `read` still returns the value, `write` over an existing item returns `false` when the requested class is stricter than the one the item keeps (nothing is written; the previous value stays readable), and one `[Pyreon]` warning per key names the item and both classes. `whenPasscodeSetThisDeviceOnly` writes fail on a device without a passcode, which includes most simulators.

  New options: `useOidc({ sessionAccessibility })` (`@pyreon/auth`, the native session store's class, same values) and `useSecureStorage({ accessibility })`, which takes `'afterFirstUnlock' | 'afterFirstUnlockThisDeviceOnly' | 'whenUnlocked' | 'whenUnlockedThisDeviceOnly' | 'whenPasscodeSetThisDeviceOnly'` (a string literal; the native compiler lowers it on both targets and warns, keeping the default, for anything it cannot read). Android always keeps secrets on the device (the Keystore key is never backed up), records the class and does not enforce the unlock requirements; the web ignores the option.

  Android: new `create-multiplatform` apps exclude the encrypted secrets file (`pyreon_secure.xml`) from backups and device transfer (`res/xml/backup_rules.xml`, `res/xml/data_extraction_rules.xml`). An existing app adds the same two files and manifest attributes; the multiplatform guide has them.

- [#4933](https://github.com/pyreon/pyreon/pull/4933) [`1be98a5`](https://github.com/pyreon/pyreon/commit/1be98a5296a3d4438eab847d6d9d074b973a7eac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vite` is now a peer dependency of `@pyreon/zero`, `@pyreon/zero-cli` and `@pyreon/zero-content` (`^8.3.8`), no longer a regular dependency. Before, an app whose own `vite` resolved differently from Zero's got a second copy under `node_modules/@pyreon/zero/node_modules/vite`, and `zero build` failed in the SSR step with `Cannot redefine property: filter` ([#4926](https://github.com/pyreon/pyreon/issues/4926)).

  **Breaking for apps that did not declare `vite` themselves** and relied on Zero installing it: add it to the app's `devDependencies` (`bun add -D vite`). Apps made with `create-zero` already declare it there. `devDependencies` is enough: nothing `@pyreon/zero` or `@pyreon/zero-content` loads at runtime imports Vite (the public-env loader in `@pyreon/zero/server` now imports it lazily, inside the build-time `config` hook), so a deployed server installed with `--production`, as the scaffolded Dockerfiles do, starts without it.

  Upgrade: manual — add `vite` `^8.3.8` to the app's devDependencies if the app does not declare it yet.

  When the client build ran on a different Vite copy than the one `@pyreon/zero` resolves, the SSR/SSG sub-build now forwards your plugins with fresh copies of their object-form hooks (`transform: { filter, handler }`), so it no longer crashes with two Vite copies installed. With one Vite (the normal case) your plugins are forwarded as the same objects, as before.

  New `create-zero` and `create-multiplatform` apps install `vite` `^8.3.8` (was `^8.3.7`, which admitted a Vite below Zero's floor).

## 0.55.0

### Minor Changes

- [#4788](https://github.com/pyreon/pyreon/pull/4788) [`09a6d23`](https://github.com/pyreon/pyreon/commit/09a6d23a929c537c0c9b16500a503d84ab2cd8a2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android remote images now use Coil 3. A remote `<Image src="http…">` emits `import coil3.compose.AsyncImage` instead of `coil.compose.AsyncImage`, and the `create-multiplatform` Android template depends on `io.coil-kt.coil3:coil-compose:3.6.3` and `io.coil-kt.coil3:coil-network-okhttp:3.6.3` instead of `io.coil-kt:coil-compose:2.7.0`.

  Breaking for existing scaffolded Android apps that render a remote `<Image>`: in `android/app/build.gradle.kts`, replace `implementation("io.coil-kt:coil-compose:2.7.0")` with:

  ```kotlin
  implementation("io.coil-kt.coil3:coil-compose:3.6.3")
  implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
  ```

  The network artifact is required: Coil 3 has no HTTP fetcher by default, so without it an http(s) image renders nothing.

- [#4904](https://github.com/pyreon/pyreon/pull/4904) [`33032db`](https://github.com/pyreon/pyreon/commit/33032dbae35037120e22254d616dcab8df79bbad) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A scaffolded app has one version source: `version.xcconfig` at the project root sets `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION`. The iOS target takes it as its base configuration and `Info.plist` reads the two settings (`CFBundleShortVersionString`, `CFBundleVersion`); the Android module reads the same keys for `versionName` and `versionCode`, and fails the build by name when the file or a key is missing or the build number is not a valid `versionCode`. A release bump is one edit, and the retained crash symbols are filed under the same numbers on both platforms. The scaffold's Android module also reads the `pyreon-native.dependencies` and `pyreon-native-rules.pro` files `pyreon-native wire` now writes (artifacts and R8 rules of the opt-in capabilities the app uses), and its `.gitignore` now ignores those two and `pyreon-native.srcdirs`, which held one machine's absolute paths and was committable.

  Upgrade for an existing app: optional for versions (copy `version.xcconfig` and the two wirings from a new app to get one version source); required only when the app adopts `useBackgroundTasks` (see the `@pyreon/hooks` changeset).

### Patch Changes

- [#4810](https://github.com/pyreon/pyreon/pull/4810) [`42c6de7`](https://github.com/pyreon/pyreon/commit/42c6de7a0b9374db0f94bf04b54f36ae04ea8c95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Piped command output is no longer cut off. `pyreon doctor --ci --json | jq` received only the first 64 KiB of the report, because the CLI called `process.exit()` right after printing, and a write to a pipe is asynchronous. The same happened to `pyreon check --json`, `pyreon lint`, `pyreon-lint --format json`, `zero doctor --ci --json`, `pyreon-native` and `atlas` (when a slow reader was still draining after 500 ms). Every command now exits only after stdout and stderr have flushed, and keeps its exit code. Reports (`--json`, doctor, check, plain, lint) are written with `process.stdout.write` and backpressure instead of `console.log`, so they also arrive whole when a bin is run with Bun (`bun <bin>`), whose `console.log` dropped what a full pipe would not take.

  `zero doctor` no longer runs the audit twice. `@pyreon/cli`'s library entry also ran the `pyreon` CLI when it was imported, so `zero doctor` printed two reports and `zero doctor --json` printed two JSON documents. The `pyreon` bin is now `bin/pyreon.js`, and importing `@pyreon/cli` runs nothing.

- [#4789](https://github.com/pyreon/pyreon/pull/4789) [`9c3818b`](https://github.com/pyreon/pyreon/commit/9c3818b0f8963ffc287e254e2463680f30284631) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh. `@pyreon/compiler` depends on `@jridgewell/sourcemap-codec` ^1.6.0, `@pyreon/table` and `@pyreon/feature` on `@tanstack/table-core` ^9.3.1, and `@pyreon/mcp` on `zod` ^4.6.7.

  New `create-zero` apps install `@tanstack/query-core` ^5.107.1, `@tanstack/virtual-core` ^3.19.11, `zod` ^4.6.7, `vite` ^8.3.7, `oxlint` ^1.93.0 and `oxfmt` ^0.78.0. The `@tanstack/table*` range it would write moved from the v8 line to ^9.3.1, which is the major `@pyreon/table` is built on. New `create-multiplatform` apps install `oxlint` ^1.93.0, `oxfmt` ^0.78.0, `typescript` ^6.0.3 and `vite` ^8.3.7.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4846](https://github.com/pyreon/pyreon/pull/4846) [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The synthetic SSG/SSR entry a build writes is now in Vite's `cacheDir`, not the app root, under a per-build name (`__pyreon-zero-ssg-entry-<pid>-<random>.js`); its bare imports still resolve as if from the root. The root can be read-only (an app shipped inside an installed package under Yarn PnP or a Nix store) and is the user's working tree. With one fixed name, two builds of the same root at once also shared the file, and the first to finish deleted it under the other (`Cannot resolve entry module …/__pyreon-zero-ssg-entry.js`). Scaffolded `.gitignore` files ignore `__pyreon-zero-ssg-entry*.js` / `__pyreon-zero-ssr-entry*.js`, which covers both forms.

## 0.54.0

### Minor Changes

- [#3999](https://github.com/pyreon/pyreon/pull/3999) [`fc00911`](https://github.com/pyreon/pyreon/commit/fc009119b79f1c97ca4bd8d19c4a076962aa7226) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scaffolded Android apps now build on the current Android stack: AGP 9.4.1 (needs Gradle 9.6+), Kotlin 2.4.21, compileSdk 37, Compose BOM 2026.09.00, and current androidx, kotlinx, okhttp 5 and media3 releases. The template was previously on AGP 8.7 and Kotlin 2.0.21, and its `kotlinOptions` block is an error under Kotlin 2.4.

  AGP 9 runs Kotlin itself, so the generated build no longer applies `kotlin("android")`. JVM target configuration moves to `kotlin { compilerOptions { … } }`. Existing apps that upgrade need Gradle 9.6 or newer.

  The generated README no longer tells you to run `./gradlew`: no Gradle wrapper is generated, so it now says to use a system `gradle` (9.6+) and shows `gradle assembleDebug`.

- [#3958](https://github.com/pyreon/pyreon/pull/3958) [`1f0208a`](https://github.com/pyreon/pyreon/commit/1f0208a1d6e55b41d65972f4ba0ab17ab4911810) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The multi-platform scaffold now ships AI-agent files, matching `create-zero`: `AGENTS.md` and `CLAUDE.md` (the project's commands, the native-subset rules, and where the capability matrix lives) and a `.mcp.json` that registers the Pyreon MCP server. A spec ties every `bun run <script>` named in the instructions to the scripts in the generated `package.json`, so the guidance cannot drift from the scaffold.

- [#3964](https://github.com/pyreon/pyreon/pull/3964) [`a59a409`](https://github.com/pyreon/pyreon/commit/a59a4090c8108d1b7fa92eaf60aed465d81f0e73) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The scaffold is now ready for on-device end-to-end testing with Maestro: the sample app carries `data-testid` values, a `.maestro/counter.yaml` flow runs unchanged on iOS and Android, and `e2e:ios` / `e2e:android` scripts build and launch the app (`pyreon-native dev --once`) before running the flows. `MainActivity` now exposes test tags as Android resource ids (without it, `id:` selectors match nothing on Android) and pads for the system bars (on Android 15+ the top of the screen otherwise sits under the status bar). Verified by running the flow with Maestro on an iOS 18.5 simulator and an API 35 emulator. The scripts need a `@pyreon/native-cli` that ships `dev`, so they work from the release that contains this change.

- [#3994](https://github.com/pyreon/pyreon/pull/3994) [`7c3272f`](https://github.com/pyreon/pyreon/commit/7c3272f02ad33482300c744f72ec7b7b34ab2ae3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Generated apps can be opened by URL out of the box ([#3984](https://github.com/pyreon/pyreon/issues/3984)). The iOS host forwards `onOpenURL` and universal links to `PyreonDeepLink`, the Android host forwards the launch intent and `onNewIntent` (the activity is now `singleTop`), and both register a URL scheme, which defaults to the project's identifier (`my-app` becomes `myapp://`) and can be chosen with `--scheme`. Previously the runtime could receive a link but the generated hosts never called it and declared no scheme, so every app had to hand-edit the Swift, the Kotlin and the manifest. Verified on an iOS 18 simulator and an Android API 35 emulator, cold start and warm. Verified web links (universal links / `autoVerify` app links) are not generated: they need a domain you control.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scaffolded release builds now keep the files that make a crash stack readable.

  `gradle assembleRelease` / `bundleRelease` copies R8's `mapping.txt` to `symbols/android/<versionName>-<versionCode>/`. The new `npm run release:ios` (`scripts/archive-ios.sh`) builds an unsigned device-SDK archive and copies its dSYM to `symbols/ios/<version>-<build>/`, after checking that its UUID matches the binary. `symbols/` is gitignored, so archive it with each release you ship. `npx pyreon-native symbolicate crash.json --symbols=symbols` reads that layout.

### Patch Changes

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `useBiometrics` on Android now shows a real BiometricPrompt. Before, the Android runtime returned false from `authenticate` and `isAvailable` whatever the device could do. It now checks `BiometricManager` for an enrolled strong biometric and resolves true only when the user authenticates.

  Breaking for existing Android apps: the build needs `implementation("androidx.biometric:biometric:1.1.0")`, and for the prompt to show, `MainActivity` must extend `androidx.fragment.app.FragmentActivity` (a `ComponentActivity` subclass). New apps from `create-multiplatform` get both.

- [#4475](https://github.com/pyreon/pyreon/pull/4475) [`6226165`](https://github.com/pyreon/pyreon/commit/622616554a579355c50df591e54ea73585dc505d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The scaffolded Android `MainActivity` asks for light system bars (`enableEdgeToEdge` with `SystemBarStyle.light`), so the status-bar clock and icons are dark and readable over the light window background instead of white on white. The repo's own example Android hosts now pad for the system bars too (`Box(Modifier.safeDrawingPadding())`, as the scaffold already did): on Android 15+ they drew under the status bar.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - create-zero, create-multiplatform, `pyreon-native`, lathe, loom and atlas now print in the shared Pyreon terminal theme (the one `pyreon doctor`, `pyreon-lint` and `zero build` use): a header line naming what ran, findings as symbol · rule · message with a `↳ file:line:col` line, and a last line that is the verdict with counts and elapsed time. Colour is truecolor on dark or light terminals (`PYREON_CLI_THEME`, `COLORFGBG`), 16 colours otherwise, plain under `NO_COLOR`, `TERM=dumb` or a pipe, and symbols fall back to ASCII when the locale is not UTF-8. Every `--json`, lathe `diff --format github|markdown|json` and LSP payload is unchanged byte for byte.

  - create-zero honours `FORCE_COLOR` and `TERM=dumb` (it ignored both), ends with `✓ created <name> · N files · <ms>`, and no longer erases earlier answers on a terminal that reports 0 columns.
  - loom: warnings use `!`, findings point at the importing files or the declaring `package.json`, and the verdict is the last stdout line; the CLI no longer calls `process.exit()`, which cut piped output off mid-line.
  - lathe: messages wrap instead of being truncated at 120 characters; `--color` / `--no-color` still force colour on and off.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every Pyreon command now prints in the shared terminal theme, and the theme gains a 256-colour level.

  - New flags: `pyreon check --gha` and `pyreon-lint --format gha` print one GitHub Actions annotation per finding. `@pyreon/lint` also exports `formatGha` and the `TermChoice` type.
  - 256 colours: a terminal that advertises 256 colours but not truecolor (`TERM=xterm-256color`, macOS Terminal, `FORCE_COLOR=2`) now gets the nearest xterm-256 colour for each role instead of 16 colours. Every index keeps at least 4.5:1 contrast on dark and light backgrounds. Colour-level options that took `0 | 1 | 2` (where 2 was truecolor) now take `0 | 1 | 2 | 3`: 2 is 256 colours and 3 is truecolor, the numbering `FORCE_COLOR` uses. `FORCE_COLOR=1|2|3` is a minimum: a terminal that advertises more keeps it.
  - Migrated: `pyreon check`, `plain`, `add`, `context` and the usage errors; `pyreon-lint --list`, `--why-off`, `--init` and watch mode; `zero dev` and the failure output of every `zero` command; the zero build's route-mode table and perf advisor; `lathe pull` and `--watch`; usage errors in `pyreon-native`, atlas and loom; `loom build` and `loom dev` status lines; create-zero's argument and fatal errors; the MCP server's fatal error.
  - States the reference did not show: an empty run ends on `ℹ` (never `✓`), a run stopped with Ctrl-C ends on `! interrupted · elapsed` and exits 130 (watch modes end on `ℹ stopped watching` and exit 0), and a table that does not fit a narrow terminal stacks its rows instead of cutting them.
  - Lines wrap at the terminal's width, at most 100 columns; `PYREON_CLI_WIDTH` sets it. A verdict too long for the line moves its counts onto an indented line.
  - `pyreon-lint --watch` now prints a verdict after a clean re-lint, so a fixed problem no longer stays on screen.
  - Every `--json` output is unchanged byte for byte.

- [#4684](https://github.com/pyreon/pyreon/pull/4684) [`448c2d0`](https://github.com/pyreon/pyreon/commit/448c2d0e7eb0a34986ea3d97f117d923316abd1f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The scaffolded `.gitignore` now ignores the files Pyreon tooling writes into the app root: `.pyreon/`, `.pyreon-lpih.json` and the temporary `__pyreon-zero-ssg-entry.js` / `__pyreon-zero-ssr-entry.js`.

- [#4009](https://github.com/pyreon/pyreon/pull/4009) [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation only: the README told users to run `npx create-multiplatform`, which resolves an unscoped npm package that does not exist. It now uses `npm create @pyreon/multiplatform@latest` / `npx @pyreon/create-multiplatform`.

- [#4530](https://github.com/pyreon/pyreon/pull/4530) [`5ab63c0`](https://github.com/pyreon/pyreon/commit/5ab63c0446a68b3cf9e1e570f01a3b214d4e54f9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Read a signal one way in JSX: `count()`.

  The compiler auto-calls a bare `{count}` in JSX, but only for a `const` signal or computed it can see, TypeScript rejects the bare form in expressions and typed component props, and without the Pyreon compiler (vitest's JSX transform, compat projects) the two forms behave differently. One called form is the only rule that holds in every position.

  - New rule `pyreon/consistent-signal-read` (style, on in the `readable` layer). It flags a bare known signal in JSX and fixes it to `count()` wherever the compiler emits the same code for both forms. It reports without a fix the whole value of a component prop (on iOS and Android `<Field value={draft}>` is a two-way binding). It skips Plain Mode files, files the Pyreon compiler does not lower, names bound more than once, identity uses (`{ count }`, spreads) and `on*` / `ref` values. `form: "bare"` asks for `{count}` where the bare form type-checks and compiles the same. There are now 141 rules.
  - `pyreon/no-signal-in-props` now fires only in files the Pyreon compiler does not lower (test files, compat projects, a foreign `@jsxImportSource`). In a compiled file `<Comp x={sig()} />` is a reactive prop (`_rpd(sig)`), so the rule was wrong there and pushed authors toward the bare form.
  - The `create-zero` dashboard template and the `create-multiplatform` scaffold read their signals with `count()`.

- [#4479](https://github.com/pyreon/pyreon/pull/4479) [`e195518`](https://github.com/pyreon/pyreon/commit/e195518d5ac7384a0c6cafbfc3b4b4f3c1f3a1c6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/lint` gets a `readable` preset: rules about how code reads, with the spacing fixed for you.

  Turn it on with one line in `.pyreonlintrc.json`:

  ```json
  { "preset": ["recommended", "readable"] }
  ```

  `preset` now takes a list, composed left to right. `readable` and `readable-strict` are layers: they set only their own rules, so `["strict", "readable"]` keeps strict's errors and adds readability warnings. They turn on six new opt-in rules in a new `style` category and group:

  - `pyreon/padding-between-declarations` (auto-fixable): a blank line between adjacent top-level statements or class members when either spans lines.
  - `pyreon/padding-before-return` (auto-fixable): a blank line before a `return` that follows a multi-line statement or three or more statements.
  - `pyreon/padding-between-component-sections` (auto-fixable): a component reads setup → behaviour → render, with a blank line between sections. Handlers and effects share one section, because `effect()` runs when it is created.
  - `pyreon/padding-around-multiline-blocks` (auto-fixable, `readable-strict`): a blank line around multi-line `if` / `for` / `try` / `switch` blocks inside a function.
  - `pyreon/max-jsx-depth`: a component's JSX nests at most 6 deep (5 in strict), and the message names the subtree to extract. Fragments and control-flow components (`<For>`, `<Show>`, …) add no depth.
  - `pyreon/no-nested-ternary-branch`: no ternary inside another ternary's branch; flat chains are fine up to 4 outcomes (3 in strict).

  The fixes only insert blank lines between statements, which oxfmt keeps, so `--fix` and the formatter never fight. Two matching presets ship for the other tools: `@pyreon/lint/oxlint/readable.json` (function length, complexity, depth, parameters and file length, for `.oxlintrc.json` to extend) and `@pyreon/lint/oxfmt` (formatting with sorted imports, for `oxfmt.config.ts`).

  Also in `@pyreon/lint`:

  - The language server offers code actions: a quick fix for every auto-fixable finding, and `source.fixAll.pyreon` for `editor.codeActionsOnSave`. It now lints each file with the project's own `.pyreonlintrc.json` (it used a fixed `recommended` before), and diagnostic ranges are exact (they started one character early).
  - `pyreon-lint` without `--preset` now uses the config file's preset. It used to apply `recommended` and ignore the file's choice. `--preset` takes a comma list.
  - `--watch` now reads `.pyreonlintrc.json`.
  - Suppression comments accept a reason: `// pyreon-lint-disable-next-line <rule> -- <why>`. A whole file opts out with `// pyreon-lint-disable-file <rule> -- <why>`. The reason is required there, and a directive without one is ignored and reported.
  - The language server frames messages by bytes. A document containing any non-ASCII character used to be cut short and dropped.
  - The VS Code extension starts the `pyreon-lint` bin (it used to start a module that exits immediately) and declares its `vscode-languageclient` dependency.

  New `create-zero` projects with lint on, and every new `create-multiplatform` project, ship the readable setup: the preset plus block padding, `.oxlintrc.json`, `oxfmt.config.ts`, the `oxlint` and `oxfmt` dev dependencies, `lint` / `format` / `fix` scripts, and `.vscode/` settings that format and fix on save. A fresh create-zero project of every template lints with zero findings, and its first `bun run format` changes nothing: the templates use `<For>` lists, validate their API body, and are formatted with the shipped preset. The same holds for a new create-multiplatform project: every file it writes (`App.tsx`, `package.json`, the JSON configs, `index.html`, the Maestro flow and the markdown) is already in the formatter's shape. Its README no longer starts a line with `+`, which Markdown read as a list item.

- [#4216](https://github.com/pyreon/pyreon/pull/4216) [`2c85b8d`](https://github.com/pyreon/pyreon/commit/2c85b8d6f68cc01a1bf9c38ecd43daf9b0bb5f95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `scripts/ensure-release-keystore.sh` generates a random keystore password per project instead of the fixed `pyreon-local` shared by every scaffold. The password is passed to `keytool` through the environment rather than argv, and is written only to the gitignored, owner-only `android/keystore.properties`.

- [#4519](https://github.com/pyreon/pyreon/pull/4519) [`5fdb9c7`](https://github.com/pyreon/pyreon/commit/5fdb9c726905b8b20907a03b5c41fe5b144add14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments name the one-folder TodoMVC and Tasks example apps (`examples/native-todomvc/`, `examples/native-tasks/`). No behaviour change.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4052](https://github.com/pyreon/pyreon/pull/4052) [`2de6084`](https://github.com/pyreon/pyreon/commit/2de6084df506180f468f9674fa341fea50044574) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` now hosts a whole web flow on iOS and Android: the page gets the browser chrome it would get in a browser, and the view can fill the screen.

  Browser chrome ([#3982](https://github.com/pyreon/pyreon/issues/3982)). The Android host had no `WebChromeClient`, so a hosted page's `<input type="file">` never opened a picker, `navigator.geolocation` was never answered, `alert()` / `confirm()` / `prompt()` showed nothing, and `getUserMedia` was denied. The iOS host had no `WKUIDelegate`, so the dialogs were dropped and `window.open` / `target="_blank"` did nothing. Both now answer all of them: the system file chooser (on Android the document picker, or the camera for `capture`), native dialogs titled with the page's host, a per-site prompt for location / camera / microphone followed by the runtime permission, and `http(s)` / `mailto` / `tel` / `sms` links from `window.open` / `target="_blank"` handed to the system browser instead of replacing the hosted page. Location, camera and microphone are only granted when the app declares them (Info.plist usage string, AndroidManifest permission); an undeclared one is refused, and Android logs the entry to add. The `create-multiplatform` scaffold now declares the FileProvider the camera writes through, and lists the permissions and usage strings commented out.

  Sizing ([#3956](https://github.com/pyreon/pyreon/issues/3956), item 5). An unsized `<WebView>` is now the `<iframe>` default on every target: full width and 150 high. iOS used to fill whatever a stack offered while Android was 150dp, and the web filled a sized container. The new `grow` prop takes the free main-axis space of the parent `<Stack>` / `<Inline>` (Compose `Modifier.weight(1f)`, a greedy SwiftUI frame, `flex: 1 1 150px` on the web) and fills a non-stack parent. Inside a `<Scroll>` there is no free space, so the compiler drops `grow` with a named warning. `<CodeWebView>`, `<RichTextWebView>` and `<FlowWebView>` forward `grow` too.

  Breaking for apps that relied on the old defaults: on iOS an unsized `<WebView>` in a stack is no longer stretched to fill it, and on the web the iframe no longer has `height: 100%`. Add `grow` where a web view should fill its parent.

## 0.53.0

### Patch Changes

- [#3849](https://github.com/pyreon/pyreon/pull/3849) [`0e23b30`](https://github.com/pyreon/pyreon/commit/0e23b30df21bb15fc5bf8645fcd6ec6c1c1dafe9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The iOS scaffold's `preBuildScripts` now lives on the application target in `ios/project.yml`. At the YAML root XcodeGen accepted it and generated zero script phases, so an ordinary Xcode build never ran the TSX to Swift compile hook. `scripts/build-ios.sh` also passes `--app` to `pyreon-native wire`, which Xcode (running the phase from `ios/`, where there is no package.json) needs to resolve the app root.

## 0.52.0

### Minor Changes

- [#2762](https://github.com/pyreon/pyreon/pull/2762) [`03b9599`](https://github.com/pyreon/pyreon/commit/03b959918aeb2f7e6cc5fb38a0dfa674ba6babda) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scaffolded Android apps gain a real release lane: a `release` signingConfig backed by `android/keystore.properties`, a `scripts/ensure-release-keystore.sh` generator (self-signed — Play App Signing re-signs store uploads, so the local key proves the full sign→install→run path credential-free; a real upload key drops into the same properties shape), `npm run release:android`, a `testBuildType` toggle so `gradle -PpyreonReleaseTests connectedCheck` re-runs the app's instrumented tests against the signed R8-minified release artifact, test-APK-only `-dontwarn` rules for androidx.test's compile-only annotations, and a project `.gitignore` (previously absent entirely — signing material was committable).

- [#3130](https://github.com/pyreon/pyreon/pull/3130) [`bb2dc02`](https://github.com/pyreon/pyreon/commit/bb2dc025bf0f3712f36f76499916884a5de045ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A scaffolded multiplatform app now ships a `.pyreonlintrc.json` that turns the
  `portable` rule tier on, plus the `lint` script to run it.

  The two `portable` rules exist to catch shared source that will not lower to
  SwiftUI or Compose — an out-of-subset construct, a platform branch with no
  native arm — before the next native build finds it. They are `optIn`, correctly,
  because they are pure noise in a web-only project, which means
  `preset: 'recommended'` leaves them off. This scaffolder shipped no lint config
  at all, so a scaffolded native app got the native rules switched off: rules
  written for multiplatform, a multiplatform scaffolder, and they never met.

  The config has two halves and both are load-bearing. `groups: { portable }`
  enables the tier in one line — the affordance worth showing, since an app can
  then state its platform story in config rather than rule by rule. But
  `no-out-of-subset-construct` additionally fires on NOTHING until
  `portablePaths` names the files that must travel (deliberate: unscoped it
  produces thousands of findings in code entitled to the whole language, and
  which files reach iOS and Android cannot be inferred from their contents). A
  scaffolder is the one caller that knows the answer, having just created `src/`.
  Without it the group key looks like it enabled something and enables nothing —
  which is how the first cut of this change was written, and what its own test
  caught.

  Verified by running the SCAFFOLDER'S emitted config through the real `lint()`
  rather than a re-typed copy, and bisected three ways: dropping the group key,
  the paths option, or the whole file each fails.

- [#2778](https://github.com/pyreon/pyreon/pull/2778) [`ff73c97`](https://github.com/pyreon/pyreon/commit/ff73c97c74a8d668acc7b6a8ad74aa2484c77c49) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native-source resolve-and-scan toolchain — the monorepo Gap-1 fix, and the keystone for per-package native co-location.

  The scaffold hard-coded the native runtime location into the app build (iOS `project.yml` `packages:` and Android Gradle `srcDir` both pointed at a fixed `../node_modules/@pyreon/native-runtime-*` path). npm/yarn HOISTING and pnpm's symlinked store both break that: in a monorepo the runtime is usually installed at the workspace root, not the app's local `node_modules`, so the fixed path dangles and the build cannot find the runtime sources.

  `@pyreon/native-cli` gains a `wire` command and a resolver:

  - `resolveNativeSources(appDir)` walks the app's declared `@pyreon/*` deps and resolves each one's install location by walking `node_modules` upward — the same algorithm Node's resolver uses, so it is hoisting- and pnpm-symlink-safe.
  - Each package declares its native sources via a `pyreon.native` field in `package.json`, or the zero-config default dirs `native/swift/` and `native/kotlin/`. The four base runtime/router packages now declare the field pointing at their existing `Sources/PyreonRuntime` / `Sources/PyreonRouter` / `src/main/kotlin` layout, so they resolve through the SAME convention as a co-located feature package — no name-based special-casing. This is what makes per-package native co-location possible: a feature package can ship `native/{swift,kotlin}/` and it aggregates into the app build with zero config, and a third-party package opts in by declaring the field.
  - `pyreon-native wire [--app=<dir>] [--android-out=<file>] [--json]` emits the resolved build wiring: the Gradle srcDirs list (base runtime/router + every co-located feature `native/kotlin/`, deduped, absolute), the iOS SwiftPM package paths (resolved absolute), and the co-located Swift target sources grouped by module. A DECLARED-but-missing native dir is surfaced as a broken declaration (exit 2).

  Scaffolded Android apps now resolve their Kotlin source roots through this: `scripts/build-android.sh` runs `pyreon-native wire --android-out=android/app/pyreon-native.srcdirs` after the emit (before Gradle configures), and `build.gradle.kts` prefers that resolved list, falling back to the legacy fixed `node_modules` paths for a flat layout. Existing flat apps are unaffected; monorepo apps now build.

  iOS co-location target wiring (compiling co-located feature `native/swift/` into the runtime target) is a follow-up that pairs with relocating the first feature runtime; the base Swift packages already resolve through `wire` today.

### Patch Changes

- [#3577](https://github.com/pyreon/pyreon/pull/3577) [`0d12009`](https://github.com/pyreon/pyreon/commit/0d1200938646022be9db7a3704f20b13daf762a1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scaffolded Android apps no longer lose their state when the device rotates or switches to dark mode. The generated `MainActivity` now declares `android:configChanges` for rotation, screen size and layout, UI mode and keyboard changes, which is the React Native default set. Before, Android destroyed and recreated the activity on each of those changes, so every signal in the compiled app went back to its initial value. Compose now recomposes in place.

  Existing projects can get the fix by adding the same attribute to the launcher `<activity>` in `android/app/src/main/AndroidManifest.xml`:

      android:configChanges="keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode"

- [#3691](https://github.com/pyreon/pyreon/pull/3691) [`99ed841`](https://github.com/pyreon/pyreon/commit/99ed8417ee2541158b92ff6c105ce96d9a959524) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation accuracy pass over the five CLI packages — no runtime changes. `@pyreon/cli`'s README was missing the `check`/`plain`/`add`/`new`/`mcp`/`atlas`/`loom`/`lathe` commands entirely and undercounted `doctor`'s gates (8/10 instead of 13/15); rewritten against the current source, and the docs site gained `pyreon plain`/`pyreon loom`/`pyreon lathe` sections plus the `dependency-fabric` gate that two reference tables had dropped. `@pyreon/zero-cli`'s docs described `zero create` as a broken, prompt-less "copy the default template" shortcut (its actual pre-fix behavior, per the source's own history comment) instead of the full `@pyreon/create-zero` delegate it is today, and were missing `zero doctor --full` / `zero dev --routes`. `@pyreon/create-zero`'s README was missing the `monorepo` template, the `isr` render mode, `--preset`, the `--with-<feature>`/`--no-<feature>` flags, and `--typed-routes`. `@pyreon/create-multiplatform`'s docs never mentioned `--dir`/`--help`, the kebab-case project-name validation, the non-empty-target-dir refusal, or the generated `lint`/`release:keystore`/`release:android` scripts. `@pyreon/native-cli`'s README still claimed `"private": true` and "not published to npm", which stopped being true when the package started publishing; rewritten to document its full `build`/`check`/`assets`/`stage-web`/`wire` command surface.

- [#3509](https://github.com/pyreon/pyreon/pull/3509) [`cb531b9`](https://github.com/pyreon/pyreon/commit/cb531b9a14314ccbf01453856b21ba31c4ca8b1c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pin every scaffolded `@pyreon/*` dependency to `^<own version>` instead of `latest`.

  `latest` resolves each dependency independently at install time, so a
  partially published release silently scaffolds a MIXED stack — after 0.51.0
  the four native packages were still at 0.50.0, and a scaffolded app got
  0.51.0 JS over a 0.50.0 native runtime with no signal to the user. A caret
  range pinned to the scaffolder's own version fails the install loudly
  instead, which is the correct outcome for an incomplete release.
  `@pyreon/create-zero` has always derived its ranges this way; this copies
  the mechanism (`src/own-version.ts`) rather than adding a cross-package
  dependency.

- [#3121](https://github.com/pyreon/pyreon/pull/3121) [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Role-aware rule tiers — one config now covers server, client, isomorphic and
  multiplatform code, with no glob `overrides`.

  A general-purpose linter splits backend from frontend with hand-written globs
  the user keeps in sync. A framework does not have to guess: an fs-router API
  route, a `node:` import, an `island()` call and an entry file each PROVE where
  a file runs. `resolveFileRole()` reads them, strongest signal first, and
  defaults to `shared` — the strict answer, because an isomorphic file must
  satisfy both sides and guessing either one silently disables the other's rules.

  **This was already happening, badly.** Two rules classified server files with
  `filePath.includes('server')`, and `observer` contains `server` — so
  `use-intersection-observer.ts`, a client hook, was treated as a server file by
  both. Reproduced against `lintFile`, then fixed. A third rule re-implemented
  `isTestFile` inline, omitting `/__tests__/`.

  **Eleven new rules across five new groups** (113 rules, 25 categories,
  10 groups). Every one gated by the RUNNER via `appliesTo`, never by the rule —
  `exemptPaths` was opt-in per rule and 55 of 102 silently ignored it, and a role
  gate written rule-by-rule would repeat that exactly.

  - **`isomorphic`** — `no-locale-dependent-format`, `no-timezone-dependent-date`,
    `no-unstable-render-id`, `no-node-builtin-in-component`. Hydration mismatches
    that are correct in every unit test and wrong for some users in production.
  - **`backend`** — `no-sync-fs-in-request-path`, `no-floating-promise-in-handler`.
  - **`web-perf`** — `prefer-passive-listener`, `no-unbounded-raf-loop`.
  - **`portable`** — `no-out-of-subset-construct`, `no-platform-branch-without-fallback`.
    PMTC warns about these too, but only for files a native app's entry graph
    reaches; the catalog names that gap directly ("a feature no example uses is
    one no gate ever compiles"). These fire at authoring time instead.
  - **`js`** — `require-error-cause`.

  **Precision came from measurement, not taste.** Run unscoped against this repo
  the first cut produced **over 5,000 findings**; reading them produced five
  narrowings, and the final count is **11**:

  | finding              | cause                                                            | narrowing                                                |
  | -------------------- | ---------------------------------------------------------------- | -------------------------------------------------------- |
  | 4,388 subset         | web-only internals are entitled to the whole language            | fires only where `portablePaths` says a file must travel |
  | 469 floating promise | a shared util is not a request handler                           | the file must EXPORT a handler                           |
  | 149 sync fs          | Vite plugins and the compiler are server-role, not request paths | same handler gate                                        |
  | 14 raf               | a one-shot frame is ordinary                                     | must schedule ITSELF                                     |
  | 1 raf                | a double-rAF terminates                                          | self-REFERENCE, not merely nested                        |
  | 11 locale            | benches print to a console                                       | `bench/` and `e2e/` are build role                       |
  | 2 timezone           | `new Date(y, m, d).getDate()` is timezone-independent arithmetic | only Dates representing an INSTANT                       |
  | 2 error-cause        | a custom error class has no options slot                         | built-in error constructors only                         |

  **Two real bugs found and fixed by the new rules.** The scaffolded dashboard
  template formatted money and dates with no locale in 14 places — every
  generated app shipped a hydration mismatch on its own front page. Fixed with a
  `lib/format.ts` that pins locale AND timezone, which is also the pattern users
  should copy. And five `throw new Error(msg)` sites inside `catch` now pass
  `{ cause }`, so the stack points at what actually broke.

  Also closes the review finding on `no-unsanitized-inner-html`: a dead
  assignment was a half-written hop loop, and finishing it fixed a real
  false positive — a sanitized value that had been renamed once
  (`const body = clean`) was flagged.

- [#3395](https://github.com/pyreon/pyreon/pull/3395) [`9dc1fd4`](https://github.com/pyreon/pyreon/commit/9dc1fd49eea29ff7bcadb3890b353fbec3a8117e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A scaffolded iOS app can now reach its native Swift runtimes under any install layout. `pyreon-native wire --ios-out=<dir>` stages every co-located `native/swift` source into one directory that the Xcode project lists as a static source group, and the scaffold runs it on each build before the TSX compile. Previously 16 packages shipping Swift — including `PyreonForm`, `PyreonAuth` and `PyreonDatabase` — were wired on Android and unreachable on iOS, so the same shared source built on one platform and failed on the other with `cannot find 'PyreonForm' in scope`. The same command also links the two SwiftPM runtimes to wherever the install actually put them; the previous hardcoded `../node_modules/@pyreon/native-runtime-swift` exists only in a flat install, and under hoisting or pnpm `xcodegen generate` failed the spec outright with `Invalid local package`.

- [#3107](https://github.com/pyreon/pyreon/pull/3107) [`33c8eae`](https://github.com/pyreon/pyreon/commit/33c8eaed5f9123e5932fbd188d9e4b48dcf08240) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `validateSwiftWithStubs` is exported from `@pyreon/native-compiler`. It is the
  Linux-viable TYPE gate — it strips the emit's framework imports, prepends stubs
  mirroring the real SwiftUI / PyreonRuntime surface, and type-checks — and a
  consumer that GENERATES Pyreon source needs it: `validateSwift` is parse-only,
  and `validateSwiftTypecheck` needs a real Apple SDK.

  The scaffolder now uses it. Its two specs were named "compiles to valid
  SwiftUI" / "…Compose" and asserted only that the emit contained some strings —
  a shape check wearing a compile's name. The scaffolded app is the
  highest-stakes source in the repo, so it now goes through swiftc and kotlinc,
  and is asserted to emit no warnings on either target.

- [#3152](https://github.com/pyreon/pyreon/pull/3152) [`72edfc6`](https://github.com/pyreon/pyreon/commit/72edfc6548ab7a2ad543676cf6ab439da784667d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Shared `settings` in the lint config, and the four portable rules a scaffolded multiplatform app was never actually running.

  `portablePaths` is a property of the project, not of one rule — it names the directories whose source has to survive three targets, and **five** rules need that same answer. Repeating it per rule made a config a hand-maintained copy of the rule registry, and the multiplatform scaffolder listed exactly one: `no-out-of-subset-construct` fired, while `no-web-only-import-in-portable`, `prefer-canonical-primitive`, `require-native-compat-marker` and `no-css-in-js-in-portable` were silently inert in every scaffolded app.

  `{ "settings": { "portablePaths": ["src/"] } }` says it once. A key is seeded into a rule's options only when that rule DECLARES it in `meta.schema`, so a shared key can never reach a rule that would reject it as unknown; per-rule options still win. A `settings` key no rule declares is reported as a config error, since a typo there would otherwise be as silent as a typo'd rule id.

  Two fixes fell out of the fixture that proves it:

  - `prefer-canonical-primitive` fired on DOM tags inside a `<Web>` branch — the exact shape its own message recommends as the fix. It now tracks `<Web>` by depth, so leaving the subtree re-arms the rule rather than one escape hatch silencing a whole file.
  - `no-out-of-subset-construct` read `portablePaths` through its own copy of the parsing logic; all five rules now share one helper, so they cannot drift on what the key means.

- [#3557](https://github.com/pyreon/pyreon/pull/3557) [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop publishing the build's bundle-analysis report.

  `vl_rolldown_build` writes an HTML treemap per entry into `lib/analysis/`, and
  54 packages published it: every install downloaded a build report (258 KB for
  `@pyreon/charts`) that is not part of the package. Their `files` now exclude
  `lib/analysis`, as ten packages already did. `pyreon doctor`'s distribution
  gate enforces it twice: a `vl_rolldown_build` package that publishes `lib`
  must exclude the report, and the live `npm pack --dry-run` probe fails if the
  tarball carries one.

## 0.51.0

### Patch Changes

- `npx create-multiplatform --help` exited 1 and printed nothing to stdout. (1a7c3f0)

  `--help` fell through to `parseArgs`, which saw no project name and threw. The
  usage line went to **stderr** and the process exited **non-zero** — so any
  script or CI step checking the exit code treated a help request as a failure,
  and a plain `| grep` saw nothing.

  Every other published Pyreon bin (`pyreon-lint`, `zero`, `create-zero`) already
  exits 0 on stdout. This one was the outlier, and it is the first command a new
  user runs.

  `--help` / `-h` now short-circuit before any validation or filesystem work,
  print usage to stdout, and exit 0. A genuine missing project name still errors
  exactly as before, and both paths share one usage string so they cannot drift.

  The bin-liveness gate had special-cased this bin — "prints usage to stderr and
  exits 1 on --help … that IS the liveness signal" — which **encoded** the bug
  instead of catching it. That special case is removed, so the bin is held to the
  same bar as every other and a regression fails the gate.

- Drop the "native toolchain is not published, `npm install` will 404" notice — (3f1e70e)
  it ships in the same release that publishes the toolchain, so from this version
  on the notice would be the lie in the other direction.

  While `@pyreon/native-cli` and the Swift/Kotlin runtimes were `private: true`,
  the scaffolder deliberately warned after every scaffold and in the emitted
  README that the native targets could not be built from a standalone checkout.
  The stack is now publishable and rides the same fixed release group as this
  package, so the published `create-multiplatform` and the packages it declares
  always appear on npm together. The terminal notice is replaced by a one-line
  pointer to `npm run build:ios` / `build:android`; the README's warning block is
  replaced by the working contract (everything installs from npm; native builds
  need the local platform SDKs — Xcode + xcodegen, Android SDK + Gradle).

  The installability ratchet stays: `scaffold-deps-installable.test.ts` still
  fails if any scaffolded `@pyreon/*` dependency is `private: true` in the
  workspace, and its README assertion now checks the stale warning can never
  come back (bisect-verified — restoring the old README fails exactly that
  spec).

- A scaffolded multiplatform app cannot `npm install`. (624a51e)

  `@pyreon/create-multiplatform` is PUBLISHED — it is what `pyreon new --native`
  npx-runs — and the app it emits depends on five packages that are
  `"private": true` in this workspace and therefore absent from npm:
  `native-cli`, `native-runtime-swift`, `native-router-swift`,
  `native-runtime-kotlin`, `native-router-kotlin`.

  Verified against the registry: all five 404, while the web deps the same
  scaffold emits (`core`, `primitives`, `reactivity`, `vite-plugin`) resolve at
  0.50.0. The scaffolder's own closing line — "next: cd <dir> && npm install &&
  npm run dev" — fails at step one for anyone outside this repo.

  Nothing caught it. The scaffold-compile gate drives the WORKSPACE compiler
  directly, and the unit tests assert the emitted file list; neither asks whether
  the emitted package.json describes an installable app.

  The scaffolder and the scaffolded README now SAY so — the terminal prints a
  notice after every scaffold, and the README leads with a status block naming
  what works (web), what does not (native), why (`npm install` 404s on the
  unpublished toolchain, and the compiler is private too so nothing can be
  vendored), and the path that does work (a workspace checkout). A scaffolder
  that prints instructions it knows cannot succeed is worse than one that says
  nothing.

  This also adds the check. It does not fix the cause: publishing those packages is a
  release decision, and they are private deliberately. So the five are listed
  explicitly, the list may only SHRINK, and what is enforced today is that no
  SIXTH unpublished dependency joins them silently — plus the converse, that the
  web deps which DO resolve stay publishable.

- Document the `useNativeModule` escape hatch in the scaffolded README. (60073d2)

  A new multiplatform app had no indication that it can add a platform capability
  the framework does not ship — Bluetooth, ARKit, a vendor SDK — so the natural
  conclusion from the scaffold was that the built-in hook set is the ceiling and a
  missing capability means waiting for a framework release.

  The scaffolded README now shows the shape end to end: `defineNativeModule` for
  the web implementation, `useNativeModule` at the call site, and the two platform
  halves with the contract that is easy to get wrong (a NO-ARGUMENT initialiser on
  Swift, a SINGLE `Context` parameter on Kotlin, and the Kotlin class declared in
  the generated sources' package since the emit references it unqualified).

  Locked by a test asserting the README carries the contract, not just the name —
  bisect-verified.

- `<Video src autoPlay? loop? muted? controls? onStatusChange?>` — the canonical video-playback primitive. Web `<video>` (playsinline, media events → `onStatusChange`); iOS `PyreonVideoPlayer` (AVKit `VideoPlayer` over `AVPlayer`, KVO `timeControlStatus` → the same `waiting`/`playing`/`paused` vocabulary); Android `PyreonVideoPlayer` (Media3 ExoPlayer in an `AndroidView`, `Player.Listener`). The create-multiplatform Android template gains the media3 artifacts — and the okhttp artifact the runtime srcDir has required since the networking arc (absent from the template, masked because scaffolds install the runtime from npm, which lagged the workspace; the next release would have shipped scaffolded Android apps uncompilable). (5ca9b4c)

## 0.50.0

## 0.49.0

## 0.48.0

## 0.47.0

## 0.46.0

## 0.45.0

## 0.44.0

## 0.43.1

## 0.43.0

## 0.42.0

## 0.41.2

## 0.41.1

## 0.41.0

### Patch Changes

- [#2107](https://github.com/pyreon/pyreon/pull/2107) [`e6fa77c`](https://github.com/pyreon/pyreon/commit/e6fa77c514bf017cb71f6cc08bd93e0cb81fb307) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Scaffold WebView viz-bundle staging so `<WebView src="…">` resolves a local multi-file bundle from on-device app resources.

  The generated build scripts now run `pyreon-native stage-web` (gated on a `web/` project directory, so it's a no-op when absent), which copies a flat web bundle (an `index.html` + sibling `js`/`css`) into the exact location the shipped PyreonWebView runtime resolves `src` against — iOS `WebContent/` (included as an XcodeGen `type: group` so the files flatten to the app bundle's resource root for `Bundle.main.url(forResource:)`) and Android `assets/` (`file:///android_asset/`). This keeps the whole bundle on-device (the policy-safe path) and lets the html's relative asset refs resolve. Flat-only in v1; nested subdirectories are skipped with a warning.

## 0.40.0

## 0.39.0

## 0.38.0

## 0.37.1

## 0.37.0

## 0.36.0

## 0.35.0

## 0.34.0

## 0.33.0

### Patch Changes

- [#1570](https://github.com/pyreon/pyreon/pull/1570) [`445a0f1`](https://github.com/pyreon/pyreon/commit/445a0f1d9c7958056d11422b4a12402a425c8d06) Thanks [@vitbokisch](https://github.com/vitbokisch)! - create-multiplatform: scaffolded native apps now build + launch end-to-end. A local proof (Android emulator + iOS Simulator) of a scaffolded app surfaced eight scaffold bugs that compile-only validation never caught — all fixed so a fresh `create-multiplatform` app builds and runs on both targets:

  - The web entry (`entry-web.tsx`, which `mount`s against the DOM) was compiled to native code, emitting `document.getElementById(...)` into Swift/Kotlin (can't compile). The native build now skips any `.tsx` importing a web-only runtime (`@pyreon/runtime-dom` / `@pyreon/runtime-server`).
  - Android: `build-android.sh` now passes `--kotlin-package` so the emit lands in the FQN `MainActivity` imports; the root Gradle file declares the `kotlin("plugin.serialization")` version; `MainActivity` extends `ComponentActivity` (Compose `setContent` receiver) instead of plain `Activity`.
  - iOS: `project.yml` SPM-package + source + Info paths are now relative to `ios/` (where the spec lives); the `@main` entry moved to `Main.swift` (the emitted component is `generated/App.swift` — two `App.swift` files collide); the entry conforms to `SwiftUI.App` (the emitted `struct App: View` shadows the bare `App` protocol).
  - The scaffold now wires the four `@pyreon/native-*` runtime packages as SPM (iOS) / Gradle `srcDir` (Android) dependencies so the emitted `import PyreonRuntime` / `com.pyreon.runtime.*` resolve.

- [#1581](https://github.com/pyreon/pyreon/pull/1581) [`90e70a8`](https://github.com/pyreon/pyreon/commit/90e70a8d7dc4f2706e6446aeb98864a29cebb6c0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - create-multiplatform: the scaffolded Android project now ships a production **release buildType** (R8 minify + shrink, the Play Store path) plus a `proguard-rules.pro` placeholder, instead of a debug-only project. A real `./gradlew assembleRelease` with minify enabled was verified to build clean against the Pyreon Kotlin runtime — its only reflection-sensitive dependency, kotlinx-serialization (useFetch / loader payloads), ships its own R8 keep rules that R8 applies automatically, so the framework needs no manual proguard rules. (iOS already builds under `-configuration Release` whole-module-optimization via the XcodeGen-generated Release config.) So a freshly scaffolded app produces production-optimized builds on both targets out of the box.

## 0.32.0

### Patch Changes

- [#1530](https://github.com/pyreon/pyreon/pull/1530) [`6ea99ae`](https://github.com/pyreon/pyreon/commit/6ea99ae5ec9724b457459a180798abb7183b941f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Image asset pipeline (multiplatform production Phase 1): the web `<Image>` primitive now resolves BARE src names (`logo.png` — no scheme, no slash) to `/assets/<name>` so the same shared source that bundles via Assets.xcassets (iOS) / res/drawable density buckets (Android) serves the materialized copy on web. The `create-multiplatform` scaffold's build scripts run the new `pyreon-native assets` step automatically when an `assets/` directory exists.

- [#1526](https://github.com/pyreon/pyreon/pull/1526) [`099f574`](https://github.com/pyreon/pyreon/commit/099f5746a8069326e9dccf5c46c405afa2220e46) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android scaffold manifest ships `android.permission.INTERNET` by default — without it, the first `useFetch` call fails with the opaque `SocketException: socket failed: EPERM` (a real device-CI finding). Harmless for apps that never touch the network.

- [#1535](https://github.com/pyreon/pyreon/pull/1535) [`bd4526d`](https://github.com/pyreon/pyreon/commit/bd4526d7a8ac6b2474e97af980bb0ee4629396fb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Android scaffold ships `material-icons-core` — `<Icon>` now references Material glyphs at compile time (`Icons.Filled.*` via the canonical `ICON_MAP`), replacing a phantom `pyreonIcon` runtime lookup that existed only as a typecheck stub and failed every real Gradle build that used an icon.

- [#1539](https://github.com/pyreon/pyreon/pull/1539) [`543307f`](https://github.com/pyreon/pyreon/commit/543307f22920807a3eeb8cdb3be7ed8e5debde20) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Android scaffold now wires Coil (`io.coil-kt:coil-compose`) and the native CLI emits the conditional imports for `<Scroll>` (`verticalScroll`/`rememberScrollState`), `<Modal>` (`Dialog`), and remote `<Image>` (`AsyncImage`) — these primitives were stub-masked (green in the kotlinc validate loop, red on a real `gradle assembleDebug`). Now the full primitive vocabulary compiles + renders on a real Android build.

## 0.31.0

## 0.30.0

## 0.29.0

## 0.28.1

### Patch Changes

- [#1256](https://github.com/pyreon/pyreon/pull/1256) [`08ba77f`](https://github.com/pyreon/pyreon/commit/08ba77fc6dfa65a05723a9e121bbfd002f97eb3e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `name` + target-directory validation to the scaffold CLI (D4 partial).

  `createMultiplatformProject({ name, target })` now validates that `name`
  is a non-empty, npm-compliant string (lowercase, hyphens allowed, no
  spaces / colons / scoped-package shorthand) and that `target` is a path
  that either doesn't exist OR is an empty directory. Throws a labeled
  `ValidationError` with actionable guidance instead of silently
  overwriting existing files. Closes the "scaffold clobbers existing
  projects" footgun from the 2026-06 native readiness audit.

## 0.28.0

## 0.27.1

## 0.27.0

## 0.26.3

## 0.26.2
