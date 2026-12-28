import { applyDocumentAttrs } from "@pyreon/head/ssr";
import { loadOutsideRequest } from "./load-outside-request";
import { readFile } from 'node:fs/promises'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { generateActionManifest, isActionSourceFile, mayDefineActions } from './action-manifest'
import { transformServerActions } from './actions-transform'
import { innerBuildActiveInProcess, innerBuildFlagSet } from './build-flags'
import { term } from '@pyreon/ansi'
import { devOverlayDisabled } from "./dev-overlay-env";
import { declareDevParity } from "./dev-parity";
import { applyResponseHooks, claimResponseHooks, recordResponseError } from "./response-hooks";
import { _privateHeaders, _requestUsedSession, type HandlerScope } from "@pyreon/runtime-server/internal";
import { _isRefusedAnswer, _localsCarryVisitorData, _newLocals } from "@pyreon/server/internal";
import { collectBuildStats, formatBuildSummary } from './build-summary'
import { pipeline as pipeStreams, Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { ConfigEnv, Connect, Plugin, Rollup, ViteDevServer } from 'vite'
import { type IncomingMessage, type ServerResponse, STATUS_CODES } from 'node:http'
import type { ApiRouteEntry } from './api-routes'
import { generateApiRouteModule } from './api-routes'
import { adoptRouteBase } from './adopt-route-base'
import { stripBase } from './base-path'
import { isRelativeBase, resolveConfig, viteRouteBase } from './config'
import { checkOtherBuild, findServerEntry, warnInDev } from './entry-source'
import { staticPreviewPlugin } from './static-preview'
import { routeServerExportsPlugin } from './route-server-exports'
import { envFolder, fillFromEnvFiles, isEnvFile } from './env-files'
import { assertPublicEnv, loadPublicEnvVars } from './public-env'
// Used in the dev-mode SSR catch handler to convert loader-thrown
// `redirect()` errors into real HTTP redirects (302/307/308).
import { getRedirectInfo, safeRedirectLocation } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
import { matchPattern } from './entry-server'
import { _linkVisitorRequest } from './visitor-request'
import { hasServer } from './has-server'
import { type PipelineParts, zeroServerParts } from './server-parts'
import { resetSsgOutcome } from './ssg-outcome'
import { writtenOutput } from './written-output'
import { setZeroPluginConfig } from './zero-plugin-config'
import { lastStepsPlugin } from './last-steps'
import { hostHeadersPlugin } from './host-headers-plugin'
import { matchesProxyContext } from './proxy-context'
import { _missingRequestHeaders, resolveSecurity } from './security-headers'
import { addConfigHeaders, addWhenAnswered } from './vite-answer-headers'

/**
 * `@pyreon/runtime-server` and `@pyreon/server`, with their subpaths. The server
 * entry and dev import them, and an app rarely lists them, so they are looked up
 * from the app and then from zero. Every import goes the same way, through the
 * `exports` of the package: an entry and a subpath of it that come from different
 * files (`lib` and `src`) are two copies in one server, with a state of their own.
 */
const SERVER_PACKAGE = /^@pyreon\/(?:runtime-server|server)(?:\/|$)/

async function resolveServerPackage(ctx: Pick<Rollup.PluginContext, 'resolve'>, id: string, root: string) {
  const fromApp = await ctx.resolve(id, join(root, 'index.html'), { skipSelf: true })

  return fromApp ?? ctx.resolve(id, fileURLToPath(import.meta.url), { skipSelf: true })
}

import {
	DEV_OVERLAY_RESOLVED_ID,
	DEV_OVERLAY_SCRIPT_SRC,
	DEV_OVERLAY_VIRTUAL_ID,
	devOverlayModuleSource,
	renderErrorOverlay,
} from "./error-overlay";
import {
	generateMiddlewareModule,
	applyModeInference,
	detectGuardedIsr,
	detectIsrAuthRisk,
	warnGuardedIsr,
	warnIsrAuthRisk,
	generateRouteModuleFromRoutes,
	resolveAutoModeSync,
	routesDeclareLoadersSync,
	scanRouteFiles,
	scanRouteFilesWithExports,
	invalidateRouteScanCache,
	assertHydrateExports,
	applyHydrateRules,
	everyPageIslandsOnly,
	assertRouteFileShapes,
} from "./fs-router";
import { validateZeroConfig } from "./config-validation";
import { expandRoutesForLocales } from "./i18n-routing";
import { writeRouteTypes } from "./route-types-gen";
import { render404Page } from "./not-found";
import { aiPlugin } from "./ai";
import { pwaPlugin } from "./pwa";
import { faviconPlugin } from "./favicon";
import { fontPlugin } from "./font";
import { fontImportPlugin } from "./font-import-plugin";
import { imagePlugin } from "./image-plugin";
import { ogImagePlugin } from "./og-image";
import { perfAdvisorPlugin } from "./perf-advisor-plugin";
import { seoPlugin } from "./seo";
import { ssgPlugin } from "./ssg-plugin";
import { ssrPlugin } from "./ssr-plugin";
import { colorModeScript } from "./color-mode";
import { clientFlagsPlugin, mayDeclareIslandsOnly, rulesDeclareHydrate } from "./client-flags-plugin";
import { mergeServerConfig, serializeServerConfig } from "./server-config";
import { isUnsupportedMethod, requestUrlFromTarget } from "./adapters/request-runtime";
import type { RouteMiddlewareEntry, ZeroConfig } from "./types";

import { allowSecondCopyOfRegistered, withSilent } from "@pyreon/reactivity";

const VIRTUAL_ROUTES_ID = "virtual:zero/routes";

/**
 * `ssrLoadModule` wrapper that opts out of the `@pyreon/reactivity`
 * singleton sentinel for the duration of the load via a refcount-based
 * scope (`withSilent` from `@pyreon/reactivity`).
 *
 * Zero's dev SSR pipeline legitimately dual-loads `@pyreon/*` packages —
 * the outer Vite plugin process holds one set of module instances (from
 * its own `import` chain), and `ssrLoadModule` evaluates a SECOND set
 * through Vite's SSR module graph for the user's app code. Same package
 * code, two distinct module records — the sentinel would throw and crash
 * the dev server (or SSG build).
 *
 * **Why `withSilent` and NOT `process.env.PYREON_SINGLE_INSTANCE='silent'`
 * + capture/restore**: the prior env-var dance was race-prone under
 * concurrent `Promise.all` of N loads. Two scopes A + B running in
 * parallel: A captures `prev=undefined`, sets `'silent'`; B captures
 * `prev='silent'` (post-A); A's `finally` deletes env; B's `finally`
 * restores `'silent'` — leaking the silence past both scopes
 * permanently. The refcount is order-independent. See
 * `.agents/rules/anti-patterns.md` "Sentinel opt-out for legitimate
 * dual-load" and the bisect-verified test in
 * `packages/core/reactivity/src/tests/singleton-sentinel.test.ts`.
 *
 * Same opt-out pattern as `rocketstyle-collapse.ts`'s nested-SSR resolver
 * and `ssg-plugin.ts`'s built-handler import.
 */
async function ssrLoadModuleQuiet(
	server: ViteDevServer,
	specifier: string,
): Promise<Record<string, unknown>> {
	// Outside the request (dev SSR loads app modules while serving one): a
	// module's top-level code belongs to the process, as in production.
	return loadOutsideRequest(() => withSilent(() => server.ssrLoadModule(specifier)));
}

const RESOLVED_VIRTUAL_ROUTES_ID = `\0${VIRTUAL_ROUTES_ID}`;

const VIRTUAL_MIDDLEWARE_ID = "virtual:zero/route-middleware";
const RESOLVED_VIRTUAL_MIDDLEWARE_ID = `\0${VIRTUAL_MIDDLEWARE_ID}`;

const VIRTUAL_API_ROUTES_ID = "virtual:zero/api-routes";
const RESOLVED_VIRTUAL_API_ROUTES_ID = `\0${VIRTUAL_API_ROUTES_ID}`;

/**
 * Detects `--port` / `--port=N` / `-p N` / `-p=N` in `process.argv`.
 * Used by the plugin's `config()` hook to decide whether to apply the
 * default port — when the CLI was invoked with `--port`, the plugin
 * must skip its default so the CLI flag wins (see the comment at the
 * port-handling block in `zeroPlugin()` for the full precedence model).
 *
 * Exported for testing only (the plugin uses it internally).
 *
 * @internal
 */
export function argvHasPortFlag(argv: readonly string[] = process.argv): boolean {
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === "--port" || a === "-p") return true;
		if (a !== undefined && (a.startsWith("--port=") || a.startsWith("-p=")))
			return true;
	}

	return false;
}

/**
 * A relative Vite base (`./`) makes every asset URL relative to the HTML file.
 * That only works when every HTML file sits in the output root — a SPA's one
 * `index.html`. Prerendered or server-rendered pages live at any depth
 * (`about/index.html`, `/blog/post`), where `./assets/…` resolves to
 * `/about/assets/…` and 404s. Reject it there with the fix, rather than
 * shipping pages that load nothing below the root.
 *
 * @internal Exported for testing.
 */
export function assertSupportedBase(assetBase: string | undefined, mode: string | undefined, isBuild: boolean): void {
	if (!isBuild || assetBase === undefined || !isRelativeBase(assetBase) || mode === "spa") return;
	throw new Error(
		`[Pyreon] A relative base (\`${assetBase || "''"}\`) is not supported with zero mode "${mode}": its pages are written at every depth (about/index.html), where relative asset URLs resolve under the page and 404. ` +
			"Use an absolute path for a sub-path deploy (`zero({ base: '/docs/' })` or `vite build --base /docs/`), a full URL for assets on a CDN (`base: 'https://cdn.example.com/app/'`), or mode: 'spa' for a single relative index.html.",
	);
}

/**
 * Zero Vite plugin — adds file-based routing and zero-config conventions
 * on top of @pyreon/vite-plugin.
 *
 * @example
 * // vite.config.ts
 * import pyreon from "@pyreon/vite-plugin"
 * import zero from "@pyreon/zero"
 *
 * export default {
 *   plugins: [pyreon(), zero()],
 * }
 */
/**
 * Dev-mode template cache (module-level — shared across plugin instances
 * within the same Node process). `index.html` rarely changes during a dev
 * session, but `renderSsr` re-reads + transforms it per SSR request. Cache
 * the raw file content; `handleHotUpdate` invalidates it on file change.
 * `transformIndexHtml` is NOT cached — its output may carry per-request
 * timestamps / nonces injected by other plugins.
 */
let _indexHtmlCache: string | null = null;

/**
 * The custom HMR event an islands-only page reloads on (#4371): a module the
 * dev server rendered with changed. Mirrored in `client-marker.ts`.
 */
export const ISLANDS_ONLY_SSR_UPDATE_EVENT = "pyreon:ssr-update";

/** `zero()`'s accepted config: `ZeroConfig` plus the `mode: 'auto'` input. */
export type ZeroUserConfig = Omit<ZeroConfig, 'mode'> & {
	/** Render mode — or 'auto' (EXPERIMENTAL): infer per route from exports. */
	mode?: ZeroConfig['mode'] | 'auto'
};

export function zeroPlugin(userInput: ZeroUserConfig = {}): Plugin[] {
	validateZeroConfig(userInput);
	// ── mode: 'auto' (EXPERIMENTAL) — resolve inference ONCE, up front ──
	// Per-route inference happens at route-module generation (inference-as-
	// declaration: inferred modes become renderMode literals, so runtime
	// dispatch / build filtering / mode errors need zero auto-awareness).
	// The APP-LEVEL pipeline (server vs pure-static) must be decided at
	// plugin-factory time, before any async hook: scan synchronously.
	let userConfig: ZeroConfig;
	if (userInput.mode === 'auto') {
		const routesDirGuess = `${process.cwd()}/src/routes`;
		const { mode, pages } = resolveAutoModeSync(routesDirGuess, userInput.routeRules, {
			existsSync,
			readdirSync,
			readFileSync,
			statSync,
		});
		// oxlint-disable-next-line no-console
		console.log(
			`[Pyreon] mode: 'auto' → '${mode}' (${pages} page route(s) scanned; the build mode table shows the per-route inference — explicit renderMode exports and routeRules always win)`,
		);
		userConfig = { ...userInput, mode, _autoMode: true };
	} else {
		userConfig = userInput as ZeroConfig;
	}
	const config = resolveConfig(userConfig);
	let routesDir: string;
	// Files the current action manifest maps (see action-manifest.ts). The
	// dev watcher regenerates the manifest when a file joins or leaves it.
	let actionManifestFiles = new Set<string>();
	let root: string;
	// True for `vite build`, false for the dev server. Captured in
	// configResolved; decides whether the client route module carries hmrIds.
	let isBuild = false;
	// PZ-11 — `server.proxy` context keys, captured in configResolved. The
	// dev middlewares below register during `configureServer` (which runs
	// BEFORE Vite installs its internal middlewares, proxy included), so
	// they sit UPSTREAM of the proxy. Any URL owned by a proxy context must
	// fall through (`next()`) or zero's SSR/404 catch-alls swallow it.
	let proxyContexts: string[] = [];
	// Which `.env` files the server's code has its values from; unset in a test
	// run. Set in config().
	let readEnvFiles: { dir: string | false; fill: () => Promise<void> } | undefined;

	// The virtual routes module. `ssr` is true for a server module graph (see the
	// `serverLoaders` and `hmrIds` options below). A helper so `load` stays a
	// plain dispatch on the virtual id.
	async function loadRoutesModule(ssr: boolean): Promise<string> {
		try {
			// Detect each file's optional exports up front so the
			// generator emits the optimal shape:
			//   • lazy() for routes that only export `default` (best code splitting)
			//   • Direct mod.loader/.guard/.meta access for routes with metadata
			//   • No spurious IMPORT_IS_UNDEFINED warnings from Rolldown
			const baseRoutes = await scanRouteFilesWithExports(routesDir, config.mode);
			// Name the FILE for a route that cannot work (no default export,
			// default-only layout, literal `loader`) instead of a page that
			// spins on its loading state with a 200.
			assertRouteFileShapes(baseRoutes);
			// PR H — fan routes into per-locale variants when `i18n` is
			// configured. No-op when unset; identity-returns the input
			// otherwise so existing apps see byte-identical output.
			const expandedRoutes = config.i18n
				? expandRoutesForLocales(baseRoutes, config.i18n)
				: baseRoutes;
			// mode: 'auto' — inference-as-declaration (see zeroPlugin head).
			const modeRoutes = config._autoMode ? applyModeInference(expandedRoutes, config.routeRules) : expandedRoutes;
			// `export const hydrate` and `routeRules` `hydrate` (#4371): a valid
			// value, and never on a page rendered 'spa'. Same file-level mode
			// resolution as the mode table. Then a rule's `hydrate` is stamped
			// onto the pages it governs, as if they exported it.
			assertHydrateExports(modeRoutes, config.mode ?? "ssr", config.routeRules);
			const routes = applyHydrateRules(modeRoutes, config.routeRules);
			// Every page islands-only: the browser never starts the app, so the
			// CLIENT build gets no route code. A `routes: () => import(
			// 'virtual:zero/routes')` in the entry then puts nothing of the app
			// into the client graph, whose chunks (and global tree-shaking) would
			// otherwise be shaped by code no page loads: on pyreon.dev that cost
			// every page about 9 KB gzip. The server graph keeps every route.
			if (isBuild && !ssr && everyPageIslandsOnly(routes, config.routeRules)) {
				return "export const routes = []";
			}
			// Build-time ISR safety: an isr-mode route whose source reads
			// request cookie/authorization state is per-user — with the
			// default cache key (or 'path-only') the runtime REFUSES to
			// cache it (silent per-request refusal in prod logs). Name the
			// file now, at build/dev time. A custom cacheKey FUNCTION skips
			// the credential refusal, so it suppresses the warn (a LOADER read
			// is still never cached: the runtime marks it per-visitor).
			if (typeof config.isr?.cacheKey !== "function") {
				warnIsrAuthRisk(detectIsrAuthRisk(routes, config.mode ?? "ssr", config.routeRules));
			}
			// A page behind a guard is never cached, under any cacheKey.
			warnGuardedIsr(detectGuardedIsr(routes, config.mode ?? "ssr", config.routeRules, config.isr?.revalidate));
			// SSG mode: lazy() route splitting by default (parity with
			// SSR/SPA). Opt-out via `ssg.splitChunks: false` for tiny
			// sites that prefer single-chunk + instant navigation.
			//
			// Pre-2026-Q3: SSG was hardcoded to `staticImports: true`
			// (bundle everything). Trade-off was instant post-hydration
			// nav, but the initial bundle grew linearly with route
			// count — a 50-route docs site shipped all 50 route
			// components on first paint. Lazy splitting (now the
			// default for SSG) fixes that: only the landing route +
			// deps load up front, the rest fetch on navigation. See
			// `ssg.splitChunks` JSDoc in types.ts for the crossover-
			// point rationale.
			const ssgSplitDisabled =
				config.mode === "ssg" && config.ssg?.splitChunks === false;
			const routeModule = generateRouteModuleFromRoutes(routes, routesDir, {
				staticImports: ssgSplitDisabled,
				// Phase 5 — the SSR module graph gets the real serverLoader
				// function imports; the client graph gets only the
				// hasServerLoader marker (the .server.ts sibling is
				// structurally unreachable from the client bundle).
				serverLoaders: ssr,
				asksServer: hasServer(config),
				// A lazy route's `hmrId` is the absolute path of its file.
				// Dev needs it in the browser (HMR) and every server graph
				// needs it (modulepreload lookup); a production client
				// build would only ship it, so it is left out there.
				hmrIds: !isBuild || ssr,
			});
			// Register the i18n config in BOTH graphs so `useLocale()` can
			// derive the locale from the URL in production SSR, SSG and on
			// the client — not only under the dev middleware's ALS store —
			// and the app-root provider of the routed locale, which writes
			// `<html lang dir>` (imported only here, so an app without i18n
			// never bundles it).
			return config.i18n
				? `${routeModule}\nimport { _registerI18nConfig as __zeroRegisterI18n, _LocaleRoot as __zeroLocaleRoot } from "@pyreon/zero/internal";\n__zeroRegisterI18n(${JSON.stringify(config.i18n)}, __zeroLocaleRoot);\n`
				: routeModule;
		} catch (err) {
			// A [Pyreon] diagnostic (invalid route file, loader + server
			// loader conflict, …) names the fix — surface it instead of
			// silently serving an app with no routes. The next request reads the
			// folder again, also when it comes before the watcher's event.
			invalidateRouteScanCache(routesDir);
			if (err instanceof Error && err.message.startsWith("[Pyreon]")) throw err;
			return `export const routes = []`;
		}
	}

	const mainPlugin: Plugin = {
		name: "pyreon-zero",
		enforce: "pre",

		configResolved(resolvedConfig) {
			// zero() is layered ON TOP of @pyreon/vite-plugin (the JSX
			// transform). Without it every route fails to parse — ten
			// cryptic JSX errors instead of the one cause. Fail once, clearly.
			assertPyreonPluginPresent(resolvedConfig.plugins, `${resolvedConfig.root}/src/routes`);
			root = resolvedConfig.root;
			isBuild = resolvedConfig.command === "build";
			routesDir = `${root}/src/routes`;
			proxyContexts = Object.keys(resolvedConfig.server?.proxy ?? {});
			// Two bases (see `routeBaseOf` in config.ts): the ROUTE base the
			// router, `__ZERO_BASE__` and the server use, and the ASSET base —
			// Vite's resolved `base`, which may be `./` or a CDN URL. Using the
			// asset base for routes made every link `/https://cdn…/about`.
			assertSupportedBase(resolvedConfig.base, config.mode, isBuild);
			adoptRouteBase(config, userConfig.base, resolvedConfig.base);
			// `config()` seeded these defines with zero's own base; the final
			// route base can differ (a CLI / vite.config base), so rewrite
			// them here — configResolved runs before any transform reads them.
			if (resolvedConfig.define) {
				resolvedConfig.define.__ZERO_BASE__ = JSON.stringify(config.base);
				resolvedConfig.define.__ZERO_SERVER_CONFIG__ = JSON.stringify(
					serializeServerConfig(config).value,
				);
			}
			if (isBuild && !innerBuildFlagSet()) checkOtherBuild(config, resolvedConfig);
		},

		// Server actions: give every `defineAction()` a build-time id derived
		// from its module path + binding, identical in the client and server
		// bundles, and strip the handler from the client bundle. See
		// `actions-transform.ts`.
		transform(code, id, options) {
			if (id.startsWith("\0") || !/\.[mc]?[jt]sx?(?:\?|$)/.test(id)) return null;
			if (!code.includes("@pyreon/zero/actions")) return null;
			const file = id.split("?")[0] as string;
			const rel = relative(root, file).split(sep).join("/");
			const out = transformServerActions(code, file, rel, options?.ssr === true);

			return out === null ? null : { code: out, map: null };
		},

		async buildStart() {
			// A fresh OUTER build (or dev boot) re-scans the routes tree once;
			// nested SSR/SSG sub-builds share the outer build's memoized scan.
			if (!innerBuildFlagSet() && !innerBuildActiveInProcess()) {
				invalidateRouteScanCache(routesDir);
			}
			// Typed routes (opt-in): generate src/pyreon-routes.d.ts once at
			// build/dev start so `<Link href>` autocomplete is available.
			if (config.typedRoutes) {
				await writeRouteTypes(routesDir, root, config.mode ?? "ssr");
			}
		},

		// `hotUpdate` (not the legacy `handleHotUpdate`: Vite calls only one of
		// the two per plugin) runs once per environment.
		hotUpdate(options) {
			// Invalidate cached index.html when the file itself OR any of its
			// imported deps change. Vite calls this per-file change; we filter
			// to just `<root>/index.html`. Cache stays warm across all other
			// HMR updates (user code, deps, etc.).
			if (options.file === `${root}/index.html`) {
				_indexHtmlCache = null;
			}
			// Islands-only pages (#4371): the browser never loads the route's
			// code, so an edit to a module the SERVER rendered with (the route,
			// its layout, a component) has no client module to hot-swap, and
			// Vite sends nothing: the page stayed stale until a manual reload.
			// Tell the browser instead; an islands-only page reloads to get the
			// new server HTML (client-marker.ts), an app page ignores it.
			if (
				this.environment.name === "ssr" &&
				options.type === "update" &&
				options.modules.length > 0
			) {
				options.server.environments.client.hot.send({
					type: "custom",
					event: ISLANDS_ONLY_SSR_UPDATE_EVENT,
					data: { file: options.file },
				});
			}
			// NOTE: typed-routes regen is NOT wired here. `handleHotUpdate` fires
			// only for Vite `type: "update"` (content EDITS), never for add/delete
			// — and a content edit can't change a route's urlPath — so it would
			// never do useful work. The regen lives in the `server.watcher`
			// add/unlink handler above, where route-SET changes actually land.
		},

		/** The client entry script (see `injectClientEntry`), plus the dev overlay module in dev. */
		transformIndexHtml: {
			order: 'pre',
			handler(html, ctx) {
				const out = injectClientEntry(html, config.entryClient);
				// Dev only: the hydration-mismatch overlay. `ctx.server` is set
				// only by the dev server, so a build never sees the tag. In head,
				// so it runs before the entry (module scripts run in document
				// order) and its handler is registered before hydration. No
				// hydration in an all-SPA app, so nothing to install there.
				// `PYREON_DEV_OVERLAY=off` (set by the e2e web servers) leaves a
				// hydration mismatch as the console warning it always was: the
				// overlay is a modal, and a suite that clicks through a page with a
				// known mismatch would be blocked by it. The overlay's own e2e
				// suite does not set it.
				if (!ctx?.server || config.mode === 'spa' || devOverlayDisabled()) return out;
				return {
					html: out,
					tags: [
						{
							tag: 'script',
							attrs: { type: 'module', src: DEV_OVERLAY_SCRIPT_SRC },
							injectTo: 'head' as const,
						},
					],
				};
			},
		},

		// An external package is loaded by Node, from `lib`, next to the copy that
		// Vite serves. `ssr.external` is in these options by now.
		configEnvironment(_name, options) {
			const external = options.resolve?.external;
			if (Array.isArray(external)) options.resolve!.external = external.filter((id) => !SERVER_PACKAGE.test(id));
		},

		resolveId(id) {
			if (id === DEV_OVERLAY_VIRTUAL_ID) return DEV_OVERLAY_RESOLVED_ID;
			if (id === VIRTUAL_ROUTES_ID) return RESOLVED_VIRTUAL_ROUTES_ID;
			if (id === VIRTUAL_MIDDLEWARE_ID) return RESOLVED_VIRTUAL_MIDDLEWARE_ID;
			if (id === VIRTUAL_API_ROUTES_ID) return RESOLVED_VIRTUAL_API_ROUTES_ID;
			if (SERVER_PACKAGE.test(id)) return resolveServerPackage(this, id, root);
		},

		async load(id, loadOptions) {
			if (id === DEV_OVERLAY_RESOLVED_ID) return devOverlayModuleSource();
			if (id === RESOLVED_VIRTUAL_ROUTES_ID) return loadRoutesModule(loadOptions?.ssr === true);

			if (id === RESOLVED_VIRTUAL_MIDDLEWARE_ID) {
				// Plus the build-time action manifest (action-manifest.ts): this
				// module is what every server entry and the dev pipeline import,
				// so a fresh server knows every action id up front.
				const generated = generateActionManifest(root);
				actionManifestFiles = generated.files;
				const manifest = generated.code;
				try {
					const files = await scanRouteFiles(routesDir);
					return `${manifest}\n${generateMiddlewareModule(files, routesDir, generated.modules)}`;
				} catch (_err) {
					return `${manifest}\nexport const routeMiddleware = []`;
				}
			}

			if (id === RESOLVED_VIRTUAL_API_ROUTES_ID) {
				try {
					const files = await scanRouteFiles(routesDir);
					return generateApiRouteModule(files, routesDir);
				} catch (_err) {
					return `export const apiRoutes = []`;
				}
			}
		},

		configureServer(server) {
			// The dev render imports lazy route modules, and one can reach a
			// package this process already loaded with the Vite config
			// (pyreon.dev's blog plugin loads `@pyreon/zero-content`'s lib; the
			// route loads its source through the SSR graph). That pair is
			// expected, so each package loaded so far may register ONE more
			// location; a real duplicate (a third copy, or two copies of a
			// package the config never loaded) still throws with both paths.
			allowSecondCopyOfRegistered();
			// Throws for two server entries: dev does not start, and says it once.
			const warn = (text: string) => server.config.logger.warnOnce(text);
			void warnInDev(config, root, findServerEntry(root, config, warn), warn);
			// PZ-11 — visibility: when the user configures `server.proxy`,
			// zero's dev middlewares yield matching URLs to Vite's proxy
			// (registered downstream). Say so once — the original bug report
			// was a SILENT swallow, so the honoring must be discoverable.
			if (proxyContexts.length > 0) {
				server.config.logger.info(
					`[Pyreon] zero dev: honoring vite server.proxy for: ${proxyContexts.join(", ")}`,
				);
			}

			// Dev-mode API-route middleware — production wires `createApiMiddleware`
			// via `createServer`, but dev had no equivalent. API requests fell
			// through to Vite's default 404. This middleware loads the
			// `virtual:zero/api-routes` module and dispatches matching requests to
			// the route's `GET()` / `POST()` / etc. handler. Mirrors the production
			// flow in `entry-server.ts` minus the ergonomic helpers (auth, cors,
			// etc. — those plug in via user-defined Pyreon middleware which dev
			// doesn't currently load; not in scope here).
			//
			// Registered FIRST so endpoints don't get SSR'd or 404'd. Runs the
			// production request pipeline — see `dispatchDevPipeline`.
			const plan = resolveSecurity(config);
			const runPipeline = (
				req: Connect.IncomingMessage,
				res: ServerResponse,
				next: (err?: unknown) => void,
				{ url, isFile }: { url: string; isFile: boolean },
			): void => {
				const proxyOwned = proxyContexts.length > 0 && matchesProxyContext(url, proxyContexts);
				// `POST /trpc/post.add`: a dev middleware of the user's own may answer it, and Vite answers 404 when none does.
				const ownedDownstream = proxyOwned || isFile;
				dispatchDevPipeline(server, root, config, req, res, { url, proxyOwned, ownedDownstream }).then(
					(handled) => {
						if (!handled) next();
					},
					(err: unknown) => {
						// A throwing middleware answers 500 in production; in dev
						// show it in the overlay AND the terminal it points at.
						const error = err instanceof Error ? err : new Error(String(err));
						server.ssrFixStacktrace(error);
						// The same line production logs: it names the middleware, not the request.
						if (_isRefusedAnswer(error)) server.config.logger.error(error.message, { error });
						else logDevSsrError(server, url, error);
						if (res.headersSent) return res.end();
						const html = renderErrorOverlay(error, {
							root,
							url: req.originalUrl ?? url,
							kind: "middleware",
						});
						res.statusCode = 500;
						res.setHeader("Content-Type", "text/html; charset=utf-8");
						res.end(html);
					},
				).catch((err: unknown) => failDevAnswer(res, next, err));
			};

			/** Requests for a file that Vite looks for first, with the URL they were sent to: see the end of this hook. */
			const fileRequests = new WeakMap<IncomingMessage, string>();
			server.middlewares.use((req, res, next) => {
				const url = req.url ?? "/";
				const path = devPath(server, url);
				const proxyOwned = proxyContexts.length > 0 && matchesProxyContext(url, proxyContexts);
				// A file Vite sends has the headers a host sends with it after the
				// deploy; a page gets those of its request from the pipeline.
				const addFileHeaders = () => {
					if (isAppAnswer(path, req, proxyOwned)) addConfigHeaders(plan, req, res);
				};
				if (isDevServerPath(path, req)) {
					addFileHeaders();
					return next();
				}
				// A path with an extension is most often a file of Vite's.
				// NOT under `/api`: API routes live only there (top-level `api/`
				// dir), and a dotted path is a legitimate API URL
				// (`/api/users/jane.doe`, `/api/export.csv`, `/api/v1.2/x`) that
				// production dispatches — skipping it in dev returned Vite's 404.
				const isFile = !isApiPathname(path) && /\.\w+$/.test(path);
				// Outside of the base (`/robots.txt`) Vite has no files and answers 404 itself.
				if (isFile && url.startsWith(server.config.base)) {
					fileRequests.set(req, url);
					addFileHeaders();
					return next();
				}

				runPipeline(req, res, next, { url, isFile });
			});

			// Dev-mode SSR middleware — for mode: "ssr", actually render each
			// matched route server-side instead of serving the SPA shell.
			// Runs BEFORE the 404 handler so matched routes are SSR'd and
			// unmatched ones fall through to the 404 handler.
			//
			// In the other server-rendered modes (ssg, isr, auto) it renders
			// only the islands-only pages (#4371): production serves them as
			// server HTML whose islands alone hydrate, and the SPA shell made
			// dev mount the whole app there instead (a handler outside an
			// island ran in dev and did nothing in production; pyreon.dev's
			// page was empty under its old client). Registered only when a
			// route file or a rule can declare `hydrate`.
			const devSsrAll = config.mode === "ssr";
			const devSsrIslandsOnly =
				!devSsrAll &&
				config.mode !== "spa" &&
				(rulesDeclareHydrate(userConfig) || mayDeclareIslandsOnly(join(root, "src", "routes")));
			if (devSsrAll || devSsrIslandsOnly) {
				server.middlewares.use((req, res, next) => {
					const accept = req.headers.accept ?? "";
					if (!accept.includes("text/html") && !accept.includes("*/*"))
						return next();
					const pathname = req.url?.split("?")[0] ?? "/";
					const path = devPath(server, req.url);
					if (isDevServerPath(path, req)) return next();
					if (/\.\w+$/.test(path)) return next();
					// PZ-11 — honor vite `server.proxy`. This catch-all accepts
					// `Accept: */*` (fetch's default!), so without this guard a
					// proxied `GET /api/backend/x` from client code was swallowed
					// with 404 HTML (renderSsr renders the `_404.tsx` chain for
					// unmatched paths) before Vite's proxy middleware ever saw it.
					// Matched on the FULL `req.url` (incl. query string) with
					// Vite's own context semantics — see `matchesProxyContext`.
					// Dev precedence: fs api routes > server.proxy > SSR/404.
					if (
						proxyContexts.length > 0 &&
						matchesProxyContext(req.url ?? "/", proxyContexts)
					)
						return next();

					// Every page in `ssr` mode; otherwise only an islands-only one
					// (an unmatched URL falls through to the 404 handler).
					const render = () => {
						if (devSsrAll) return runSsr();
						islandsOnlyPageRoute(server, pathname).then(
							(islandsOnly) => (islandsOnly ? runSsr() : next()),
							() => next(),
						).catch((err: unknown) => failDevAnswer(res, next, err));
					};
					const runSsr = () => {
						// Build a Web Request from the Node IncomingMessage so loaders
						// can read cookies / auth headers via `ctx.request` and call
						// `redirect()` from a server-side context.
						// Origin from Host, the request-target only as a PATH (see
						// adapters/request-runtime.ts). A malformed Host falls back
						// to localhost rather than failing the dev render.
						const reqUrl =
							requestUrlFromTarget(req.url, `http://${req.headers.host ?? "localhost"}`) ??
							(requestUrlFromTarget(req.url, "http://localhost") as URL);
						const reqHeaders = new Headers();
						for (const [key, value] of Object.entries(req.headers)) {
							if (value !== undefined) {
								reqHeaders.set(
									key,
									Array.isArray(value) ? value.join(", ") : String(value),
								);
							}
						}
						const webReq = new Request(reqUrl.href, {
							method: req.method ?? "GET",
							headers: reqHeaders,
						});

						// Middleware `locals` (auth user, CSP nonce, …) reach
						// the page render exactly as in the production handler,
						// and a page that receives visitor data through them is
						// per-visitor here too (#5012).
						const pageLocals = devPipelineCtx(req)?.locals;
						if (pageLocals !== undefined) markDevPagePerVisitor(res, pageLocals);
						const sendCookies = devPageVisitor(req, res, webReq);
						// Inside the pipeline's handler scope, as production renders (#5135).
						const url = req.originalUrl ?? pathname;
						inDevHandlerScope(req, () => renderSsr(server, root, url, pathname, webReq, pageLocals)).then(
							(result) => {
								if (result === null) return next();
								finishDevPage(req, res, result.kind === "html" && result.noStore);
								if (result.kind === "guardNotFound") return endGuardNotFound(res);
								if (result.kind === "redirect") {
									// Loader-thrown `redirect()` — real HTTP redirect, same
									// contract as the production handler (302/307/308 +
									// Location). renderSsr surfaces it as data now that the
									// shared renderPage catches the throw internally.
									res.statusCode = result.status;
									res.setHeader("Location", safeRedirectLocation(result.to, devRouteBase(server)));
									sendCookies();
									res.end();

									return;
								}
								sendDevPage(res, result, sendCookies);
							},
							(err: unknown) => {
								// Loader-thrown `redirect()` — convert to a real HTTP redirect
								// (302/307/308) BEFORE the layout renders. This is the dev-mode
								// equivalent of the production handler's redirect catch.
								const info = getRedirectInfo(err);
								if (info) {
									res.statusCode = info.status;
									res.setHeader("Location", safeRedirectLocation(info.url, devRouteBase(server)));
									sendCookies();
									res.end();

									return;
								}
								const error = err instanceof Error ? err : new Error(String(err));
								server.ssrFixStacktrace(error);
								logDevSsrError(server, req.url, error);
								const html = renderErrorOverlay(error, {
									root,
									url: req.originalUrl ?? req.url,
									...devSsrErrorContext.get(error),
								});
								res.statusCode = 500;
								res.setHeader("Content-Type", "text/html; charset=utf-8");
								res.setHeader("Content-Length", Buffer.byteLength(html));
								res.end(html);
							},
						).catch((err: unknown) => failDevAnswer(res, next, err));
					};

					// PZ-11 companion — `/api/*` skip, same W24 rationale as the
					// 404 handler below. The W24 fix landed ONLY on the 404
					// handler, but in mode:'ssr' THIS middleware runs first and is
					// what actually swallows `/api/*` (unmatched → `_404.tsx`
					// chain → 404 HTML), shadowing user dev middleware and
					// `server.proxy` contexts alike. fs api routes were already
					// dispatched by the API middleware above (fs wins); the
					// remaining `/api/*` traffic belongs downstream. One
					// carve-out: a PAGE route under `/api/` is possible —
					// `isApiRoute` only claims `.ts`/`.js` files, so an
					// `api/*.tsx` file scans as a page route — so only skip when
					// no page route matches; a matching page keeps dev SSR
					// (production parity, where the SSR handler has no /api skip).
					if (path.startsWith("/api/")) {
						pageRouteMatches(server, pathname).then(
							(matches) => {
								if (matches) render();
								else next();
							},
							() => next(),
						).catch((err: unknown) => failDevAnswer(res, next, err));

						return;
					}

					render();
				});
			}

			// 404 handler — check if the requested path matches any route.
			// If not, render the nearest _404.tsx component with a 404 status.
			// Uses a sync wrapper that calls the async handler, since Connect
			// middleware does not natively support async functions.
			server.middlewares.use((req, res, next) => {
				const accept = req.headers.accept ?? "";
				// Accept HTML requests and wildcard requests (fetch without explicit Accept header)
				if (!accept.includes("text/html") && !accept.includes("*/*"))
					return next();

				const pathname = req.url?.split("?")[0] ?? "/";
				const path = devPath(server, req.url);

				// Skip static assets, Vite internal requests, and file-like paths (with extensions)
				if (isDevServerPath(path, req)) return next();
				if (/\.\w+$/.test(path)) return next();
				// W24 from chat audit — skip `/api/*` paths so user plugins that
				// register their own dev API middleware (via `configureServer`)
				// aren't shadowed by this 404 handler when their middleware is
				// registered AFTER Zero's (the typical plugin order). The dev
				// API-route dispatcher at line ~277 already handles fs-router
				// `src/routes/api/*` paths; anything else under `/api/*` falls
				// through to user middleware OR to Vite's terminal 404 — both
				// of which are correct outcomes.
				if (path.startsWith("/api/")) return next();
				// PZ-11 — honor vite `server.proxy` (see the SSR middleware
				// above): NON-/api proxy prefixes (`/graphql`, `/backend`, …)
				// were swallowed by this 404 handler in ALL modes — the W24
				// skip only covers `/api/*`. Fall through so Vite's downstream
				// proxy middleware can forward them.
				if (
					proxyContexts.length > 0 &&
					matchesProxyContext(req.url ?? "/", proxyContexts)
				)
					return next();
				// The start page without the last slash (`/app`): Vite has only a hint for it.
				if (`${pathname}/` === server.config.base) {
					res.writeHead(302, { Location: server.config.base + (req.url ?? "").slice(pathname.length) });

					return void res.end();
				}

				handle404(
					server,
					routesDir,
					pathname,
					res,
					root,
					req.originalUrl ?? pathname,
					req,
				).then(
					(handled) => {
						if (!handled) next();
					},
					(err) => {
						// oxlint-disable-next-line no-console
						console.error('[Pyreon] Error in 404 handler:', err);
						next();
					},
				);
			});

			// SSR error overlay — intercept HTML requests and catch SSR errors
			// This runs as a late middleware (return function) so it wraps
			// Vite's own SSR handling and catches rendering failures.
			server.middlewares.use((req, res, next) => {
				const accept = req.headers.accept ?? "";
				if (!accept.includes("text/html")) return next();

				const originalEnd = res.end.bind(res);
				let errored = false;

				const handleError = (err: unknown) => {
					if (errored) return;
					errored = true;
					const error = err instanceof Error ? err : new Error(String(err));
					server.ssrFixStacktrace(error);
					logDevSsrError(server, req.url, error);
					const html = renderErrorOverlay(error, {
						root,
						url: req.originalUrl ?? req.url,
					});
					res.statusCode = 500;
					res.setHeader("Content-Type", "text/html; charset=utf-8");
					res.setHeader("Content-Length", Buffer.byteLength(html));
					originalEnd(html);
				};

				res.on("error", handleError);

				// Wrap next() in try/catch to handle both sync and async errors.
				// Express-style middleware may throw synchronously or pass errors
				// through next(err), and Vite's SSR pipeline may reject promises.
				try {
					const result = next() as unknown;
					// Handle async errors from Vite's SSR pipeline
					if (
						result &&
						typeof (result as Promise<unknown>).catch === "function"
					) {
						(result as Promise<unknown>).catch(handleError);
					}
				} catch (err) {
					handleError(err);
				}
			});

			// Invalidate virtual modules when route files change. Vite watches the
			// whole root already. Never add a path that does not exist, such as a
			// pattern: Vite reads it as a name, and without macOS's file events
			// (Linux, polling) no event of the folder above it arrives any more.
			server.watcher.on("all", (event, path) => {
				// Any change under the routes dir (content edits change the
				// detected exports too) drops the memoized scan.
				if (path.startsWith(routesDir)) invalidateRouteScanCache(routesDir);
				// The action manifest lives in the route-middleware module: drop it
				// when a source file under src/ joins, leaves or changes inside the
				// manifest — not only on route add/remove. Cheap gate: a file outside
				// the manifest is read only for the marker substring.
				if (
					(event === "add" || event === "change" || event === "unlink") &&
					path.startsWith(join(root, "src")) &&
					isActionSourceFile(path)
				) {
					const inManifest = actionManifestFiles.has(path);
					let defines = false;
					if (event !== "unlink") {
						try {
							defines = mayDefineActions(readFileSync(path, "utf-8"));
						} catch {
							defines = false;
						}
					}
					if (inManifest || defines) {
						const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MIDDLEWARE_ID);
						if (mod) server.moduleGraph.invalidateModule(mod);
					}
				}
				if (
					path.startsWith(routesDir) &&
					(event === "add" || event === "unlink")
				) {
					for (const resolvedId of [
						RESOLVED_VIRTUAL_ROUTES_ID,
						RESOLVED_VIRTUAL_MIDDLEWARE_ID,
						RESOLVED_VIRTUAL_API_ROUTES_ID,
					]) {
						const mod = server.moduleGraph.getModuleById(resolvedId);
						if (mod) server.moduleGraph.invalidateModule(mod);
					}
					// Typed routes: the route SET changed (add / rename / remove),
					// so regenerate src/pyreon-routes.d.ts. This is the correct hook
					// for it — `handleHotUpdate` fires only on content EDITS (Vite's
					// `type: "update"`), which never change a route's urlPath, so the
					// regen belongs here where add/unlink actually land.
					if (config.typedRoutes) {
						void writeRouteTypes(routesDir, root, config.mode ?? "ssr");
					}
					server.ws.send({ type: "full-reload" });
				}
			});

			// Vite runs this after its own middlewares: there is no such file, so
			// the app may answer (`/sitemap.xml`, `/feed.json`), as on the built
			// server, where the static files come first too.
			return () => {
				server.middlewares.use((req, res, next) => {
					const url = fileRequests.get(req);
					if (url === undefined) return next();
					// Vite may have rewritten `req.url` to `/index.html`.
					runPipeline(req, res, next, { url, isFile: true });
				});
			};
		},

		// Vite waits for this hook and restarts the server then. The restart
		// loads vite.config first, and a `loadEnv` in it prefers what is in
		// `process.env`: the new values have to be there already.
		async watchChange(file) {
			if (readEnvFiles && isEnvFile(file, readEnvFiles.dir)) await readEnvFiles.fill()
		},

		async config(viteUserConfig, configEnv: ConfigEnv) {
			// Discover all @pyreon/* packages installed in node_modules.
			// A linked one is read from its TS source — esbuild's dep optimizer
			// would compile that with the wrong JSX runtime.
			const cwd = viteUserConfig.root ?? process.cwd()
			const { installedPyreonPackages, isTestRunner } = await import('@pyreon/vite-plugin/internal')
			const pyreonExclude = installedPyreonPackages(cwd)

			const envMode = configEnv?.mode ?? 'production'
			const envDir = envFolder(viteUserConfig, cwd)
			// Before any server code runs: loaders, API routes, a prerender. A
			// test gets only what it sets itself, never the keys of a developer.
			if (configEnv && !isTestRunner(configEnv)) {
				readEnvFiles = { dir: envDir, fill: () => fillFromEnvFiles(envMode, envDir) }
				await readEnvFiles.fill()
			}

			// Snapshot public (ZERO_PUBLIC_*) env for build-time inlining — read
			// once here from `.env*` + shell env; both client and SSR bundles get
			// the SAME values so `publicEnv()` is hydration-consistent.
			const publicEnvVars = await loadPublicEnvVars(envMode, envDir)

			// Router loader flag (production builds only). `false` compiles the
			// router's loader engine out of the bundle (~0.9–1 KB gz); `true` folds
			// the router's own guard away. Defining it EITHER way is the point:
			// left undefined, the guard stays as a runtime check. Dev never sets
			// it, so adding a loader mid-session needs no restart. A value the
			// user defined themselves always wins — it is the escape hatch for
			// routes that live outside src/routes, which createApp checks for.
			const userDefine = viteUserConfig.define ?? {}
			const routerLoadersDefine: Record<string, string> =
				configEnv?.command === "build" &&
				!("globalThis.__PYREON_ROUTER_LOADERS__" in userDefine)
					? {
							"globalThis.__PYREON_ROUTER_LOADERS__": String(
								routesDeclareLoadersSync(
									`${isAbsolute(cwd) ? cwd : join(process.cwd(), cwd)}/src/routes`,
									{ existsSync, readdirSync, readFileSync, statSync },
									hasServer(config),
								),
							),
						}
					: {};

			// Build-time gate: if the app declared `zero({ env })`, validate the
			// PUBLIC env NOW — a missing/invalid declared var FAILS the build (warns
			// in dev), catching "forgot to set ZERO_PUBLIC_X" before it ships to the
			// browser as `undefined`.
			assertPublicEnv(config.env, publicEnvVars, configEnv?.command)

			return {
				optimizeDeps: {
					exclude: pyreonExclude,
				},
				// Port handling — the zero-canonical default is 3000 (matches
				// `zero dev` / `zero preview` / the runtime adapter, and
				// matches Next.js / Remix / Astro convention).
				//
				// Apply the default UNLESS Vite's CLI was invoked with
				// `--port`/`-p` (in which case the CLI flag must win).
				// Returning `server: { port: 3000 }` unconditionally
				// clobbered `vite --port 517N --strictPort` in the e2e
				// playwright config — every webServer timed out. argv
				// detection here lets the CLI win at the source.
				//
				// Precedence (CLI > user vite.config > zero({port}) > 3000):
				//   1. `vite --port N` → argvHasPortFlag() === true → plugin
				//      omits `server.port` entirely → CLI value wins
				//   2. User `vite.config.ts server: { port: N }` → user
				//      config beats plugin in Vite's merge order
				//   3. `zero({ port: N })` → resolved into `config.port`
				//   4. Default 3000 — when no other source set a port
				//
				// `process.argv` is populated by the time Vite invokes the
				// plugin's config() hook (Vite calls plugins synchronously
				// during CLI bootstrap before applying inline overrides).
				...(userConfig.port === undefined && argvHasPortFlag()
					? {}
					: { server: { port: config.port } }),
				// Propagate an EXPLICIT `zero({ base })` to Vite's `base` — that's
				// what controls asset URL rewriting in the built HTML/JS
				// (`<script src="/blog/assets/…">`).
				//
				// Precedence: `zero({ base })` > Vite's own base (the CLI
				// `--base`, an inline `build({ base })`, or `vite.config.base`,
				// ordered by Vite) > '/'. A plugin's `config()` return is
				// merged OVER the user config, so returning the DEFAULT `/`
				// here silently swallowed every Vite-level base — the CLI flag
				// (once patched with an argv sniff, PR #1395), a programmatic
				// `build({ base })` (loom's static site, #4391) and
				// `vite.config.base` alike. Return a base only when zero was
				// given one; otherwise Vite's resolved base stands, and
				// `configResolved` makes every zero consumer (`__ZERO_BASE__`,
				// the server config, SSG preloads, CSS/OG URLs, fonts) follow
				// that FINAL value.
				...(userConfig.base !== undefined ? { base: config.base } : {}),
				define: {
					__ZERO_MODE__: JSON.stringify(config.mode),
					__ZERO_BASE__: JSON.stringify(config.base),
					// Islands-only pages load no routes module, which registers
					// this config everywhere else (island-locale.ts reads it).
					__ZERO_I18N__: JSON.stringify(config.i18n ?? false),
					// Public env snapshot — inlined into client + SSR bundles so
					// `publicEnv()` works in the browser. Only ZERO_PUBLIC_* vars.
					__ZERO_PUBLIC_ENV__: JSON.stringify(publicEnvVars),
					// The serializable part of this config, read by
					// `createServer` in the production server bundle. The
					// generated server entry cannot import vite.config.ts,
					// so without it `mode: 'isr'`, `base`, `ssr.mode` and
					// `routeRules` never reached the runtime.
					__ZERO_SERVER_CONFIG__: JSON.stringify(serializeServerConfig(config).value),
					...routerLoadersDefine,
				},
			};
		},
	};

	// Stash the original user config keyed by plugin identity so the CLI
	// (which loads vite.config.ts and inspects the plugin list) can
	// recover it via `getZeroPluginConfig(plugin)` without us hanging a
	// `_`-prefixed property off the public Plugin object.
	setZeroPluginConfig(mainPlugin, userConfig, hasServer(config));
	// Its dev middleware runs the production request pipeline
	// (`createRequestPipeline`, which `createServer` runs too) and the page
	// render: nothing there is dev-only.
	declareDevParity(mainPlugin, {
		runtime: "createRequestPipeline",
	});

	// Each render mode auto-wires its build-time companion plugin:
	//   - `ssg` → ssgPlugin (prerender every path to dist/<path>/index.html)
	//   - `ssr` / `isr` → ssrPlugin (bundle the SSR handler into
	//     dist/server/entry-server.js + dispatch adapter.build({ kind: 'ssr' }))
	//   - `spa` → no companion (SPA ships a client bundle only)
	//
	// Each companion is `apply: 'build'` so it never runs during
	// `vite dev` (runtime dev SSR is handled by mainPlugin's
	// `configureServer` middleware). Each one internally no-ops when
	// the mode doesn't match (defense-in-depth) but we omit them from
	// the chain entirely for clarity — one less closeBundle to call.
	const plugins: Plugin[] = [
		mainPlugin,
		clientFlagsPlugin(userConfig, config.mode ?? "ssr"),
		routeServerExportsPlugin(),
	];
	// Opt-in build perf advisor. Pushed BEFORE ssgPlugin so its closeBundle
	// reads `dist/.vite/manifest.json` before the SSG plugin deletes it; in
	// any mode where ssgPlugin joins the chain (ssg/ssr/isr) it defers
	// manifest cleanup to the SSG plugin (which owns it for modulepreload).
	if (userConfig.perfAdvisor) {
		const ssgInChain =
			config.mode === "ssg" || config.mode === "ssr" || config.mode === "isr";
		plugins.push(
			perfAdvisorPlugin({
				...(typeof userConfig.perfAdvisor === "object" ? userConfig.perfAdvisor : {}),
				cleanupManifest: !ssgInChain,
			}),
		);
	}
	if (config.mode === "ssg") plugins.push(ssgPlugin(userConfig), staticPreviewPlugin());
	if (config.mode === "ssr" || config.mode === "isr") {
		// Phase 2 — hybrid rendering: the SSG plugin ALSO joins server-mode
		// builds to prerender routes that declare `renderMode = 'ssg'`. Its
		// closeBundle is a cheap no-op when no route declares a static mode
		// (one file scan, no SSR sub-build). ORDER MATTERS: ssgPlugin runs
		// BEFORE ssrPlugin so prerendered `dist/<path>/index.html` files
		// exist when the ssrPlugin's adapter staging copies the client dir —
		// after staging they'd miss the `dist/client/` copy the emitted
		// node/bun server and CDN adapters serve static-first from.
		plugins.push(ssgPlugin(userConfig));
		plugins.push(ssrPlugin(userConfig));
	}

	// W20 — auto-wire imagePlugin and fontPlugin so `<Image>` / `<Font>` work
	// out of the box. Each is opt-out via `image: false` / `font: false`.
	// Auto-wired with `{}` (default config) when the field is undefined.
	// User-supplied object overrides per-field defaults.
	//
	// Why default-on: the original goal — "out of the box optimization, can
	// be disabled". A user installs `@pyreon/zero`, imports an image, and
	// expects AVIF/WebP/blur-placeholder/srcset to Just Work without
	// learning the imagePlugin API. Same for fontPlugin — declared fonts
	// are self-hosted, preloaded, font-display: swap'd, all from one config.
	if (userConfig.image !== false) {
		plugins.push(imagePlugin(userConfig.image ?? {}));
	}
	if (userConfig.font !== false) {
		plugins.push(fontPlugin(userConfig.font ?? {}));
		// `?font` import plugin pairs with `fontPlugin` — both are part of
		// the font integration; same opt-out flag. The plugin only acts
		// when a `?font` query is actually used; no cost otherwise.
		plugins.push(fontImportPlugin());
	}

	// Config-present auto-wiring for the remaining DX plugins — one config
	// surface (`zero({ seo, favicon, og, ai })`) instead of four manual
	// imports + plugin entries. Unlike image/font these are NOT default-on:
	// each needs user input to do anything meaningful (an origin, a source
	// icon, templates), so `undefined` simply means "not used" and there is
	// no `false` opt-out to learn. Supplying the config IS the opt-in.
	if (userConfig.seo) plugins.push(seoPlugin(userConfig.seo));
	if (userConfig.og) plugins.push(ogImagePlugin(userConfig.og));
	if (userConfig.ai) plugins.push(aiPlugin(userConfig.ai));
	if (userConfig.pwa) plugins.push(pwaPlugin(userConfig.pwa, userConfig.mode, userConfig.base));

	// Favicon: explicit config wins; `false` opts out entirely; OMITTED falls
	// back to FILE-CONVENTION auto-detect (`src/favicon.svg` / `src/favicon.png`
	// → full set with defaults, like Next's `app/icon.png`). The auto-detected
	// wiring carries `autoDetected: true` so a missing `sharp` soft-degrades to
	// a build warning instead of a hard error (the user never explicitly asked).
	if (userConfig.favicon) {
		plugins.push(faviconPlugin(userConfig.favicon));
	} else if (userConfig.favicon !== false) {
		const detected = detectConventionFavicon();
		if (detected) plugins.push(faviconPlugin({ source: detected, autoDetected: true }));
	}

	// Pre-paint theme script injection (`zero({ colorMode: true })`) — the manual
	// `<script>{colorModeScript}</script>` head step, automated.
	if (userConfig.colorMode) plugins.push(themeScriptInjectPlugin());

	// `zero({ security })` for what no adapter writes: a SPA build, `vite preview`.
	plugins.push(hostHeadersPlugin(config));

	// End-of-build summary (default ON, `buildSummary: false` opts out) —
	// appended LAST so its closeBundle runs after every zero post-step
	// (SSG prerender, SSR bundle, adapter staging) and reads the FINISHED
	// dist tree. Informational only; never fails the build.
	if (userConfig.buildSummary !== false) {
		const adapter = config.adapter;
		plugins.push(
			buildSummaryPlugin(
				`${config.mode} · adapter: ${typeof adapter === "string" ? adapter : adapter.name}`,
			),
		);
	}

	// In watch mode all of these last steps run before the build ends.
	plugins.push(lastStepsPlugin());

	return plugins;
}

/**
 * Prints the branded end-of-build summary (client assets with raw + gzip
 * sizes, server bundle, prerendered pages, wall-clock time) once per
 * TOP-LEVEL CLIENT build. Skips server builds (`build.ssr`) and zero's
 * recursive inner sub-builds (their re-instantiated chain includes this
 * plugin too — `innerBuildFlagSet()` is set for their whole lifetime), so
 * hybrid builds print exactly one summary. Collection + formatting are pure
 * (`build-summary.ts`); this plugin is only the timing + printing shell.
 *
 * `closeBundle` is a PARALLEL rollup hook — without `sequential: true` this
 * handler races the ssg/ssr post-steps (prerender, server bundle, adapter
 * staging) and reads a half-finished dist. `sequential` awaits every
 * previously-registered closeBundle first; being appended last + `order:
 * 'post'` puts it at the very end of the build.
 */
function buildSummaryPlugin(context: string): Plugin {
	let root = process.cwd();
	let outDir = "dist";
	let assetsDir = "assets";
	let isServerBuild = false;
	let startedAt = 0;
	let resolvedOnce = false;
	const output = writtenOutput();
	// The summary is info-level output: suppressed under `logLevel` warn /
	// error / silent, like Vite's own build report.
	// oxlint-disable-next-line no-console
	let logInfo: (msg: string) => void = (msg) => console.log(msg);

	return {
		name: "pyreon-zero-build-summary",
		apply: "build",
		configResolved(cfg) {
			// FIRST resolution only: zero's recursive inner sub-builds REUSE this
			// plugin instance (their chain is built from the same config), so
			// configResolved re-fires with the SERVER sub-build's config —
			// clobbering outDir/ssr right before the outer (sequential, post)
			// closeBundle finally runs. The outer client build resolves first;
			// that's the build this summary describes.
			if (resolvedOnce) return;
			resolvedOnce = true;
			root = cfg.root;
			outDir = cfg.build.outDir;
			assetsDir = cfg.build.assetsDir;
			isServerBuild = Boolean(cfg.build.ssr);
			logInfo = (msg) => cfg.logger.info(msg);
		},
		buildStart() {
			// First build only — inner sub-builds re-fire this on the reused
			// instance and would clobber the wall-clock start (same reuse as
			// configResolved above).
			if (startedAt !== 0) return;
			startedAt = performance.now();
			// An earlier build in this process prerendered its own pages. Not in
			// an inner server build, which runs after this build's prerender.
			if (!innerBuildFlagSet()) resetSsgOutcome();
		},
		writeBundle: output.written,
		closeBundle: {
			sequential: true,
			order: "post",
			handler() {
				if (isServerBuild || innerBuildFlagSet() || !output.take()) return;
				try {
					const dist = isAbsolute(outDir) ? outDir : join(root, outDir);
					const stats = collectBuildStats(dist, assetsDir);
					const lines = formatBuildSummary(stats, {
						color: term.level,
						theme: term.theme,
						unicode: term.unicode,
						context,
						elapsedMs: performance.now() - startedAt,
					});
					for (const line of lines) logInfo(line);
				} catch {
					/* summary is informational only — never fail a finished build */
				}
			},
		},
	};
}

/**
 * File-convention favicon detection — `src/favicon.svg` (preferred: one
 * scalable source renders every size) or `src/favicon.png`, relative to the
 * project root. `public/favicon.svg` is deliberately NOT detected: Vite
 * copies `public/` verbatim, so the plugin's emitted `favicon.svg` would
 * collide with it.
 *
 * Uses `process.cwd()` by default — vite.config.ts always evaluates with
 * cwd = project root (same assumption every file-convention Vite plugin
 * makes at construction time; the resolved Vite root isn't known until the
 * `config` hook, which is too late to decide the plugin list).
 *
 * @internal exported for testing
 */
export function detectConventionFavicon(root: string = process.cwd()): string | null {
	for (const candidate of ["src/favicon.svg", "src/favicon.png"]) {
		if (existsSync(join(root, candidate))) return candidate;
	}

	return null;
}

/**
 * W19 — put the client entry script before `<!--pyreon-scripts-->` so users
 * don't have to add `<script type="module" src="/src/entry-client.ts">` to
 * `index.html` by hand. Unchanged when `entryClient === false`, when the
 * template has no `<!--pyreon-scripts-->` (not a Zero-shaped template), or
 * when it already references the entry.
 * @internal
 */
export function injectClientEntry(html: string, entryClient: string | false | undefined): string {
	if (entryClient === false) return html;
	const entry = entryClient ?? '/src/entry-client.ts';
	if (!html.includes('<!--pyreon-scripts-->')) return html;
	if (html.includes(`src="${entry}"`)) return html;
	if (html.includes(`src='${entry}'`)) return html;
	const tag = `<script type="module" src="${entry}"></script>`;
	// Replacer function: `entry` is user config and must not be read as a
	// `$`-replacement pattern.
	return html.replace('<!--pyreon-scripts-->', () => `${tag}\n    <!--pyreon-scripts-->`);
}

/**
 * Injects zero's pre-paint `colorModeScript` into every page `<head>` (prepend,
 * so it runs before stylesheets paint — that's the whole FOUC-prevention
 * point). Content is the same `colorModeScript` string users previously pasted
 * manually, so `colorModeScriptCspHash` covers the injected tag under a strict
 * CSP unchanged.
 */
function themeScriptInjectPlugin(): Plugin {
	return {
		name: "pyreon-zero-theme-script",
		transformIndexHtml: {
			order: "pre",
			handler() {
				return [
					{
						tag: "script",
						children: colorModeScript,
						injectTo: "head-prepend" as const,
					},
				];
			},
		},
	};
}

function hasJsxRouteFile(dir: string): boolean {
	if (!existsSync(dir)) return false;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.isDirectory()) {
			if (hasJsxRouteFile(`${dir}/${entry.name}`)) return true;
		} else if (/\.[jt]sx$/.test(entry.name)) return true;
	}

	return false;
}

/**
 * Throw a single actionable error when `@pyreon/vite-plugin` (plugin name
 * `pyreon`) is missing from the Vite config.
 * @internal
 */
export function assertPyreonPluginPresent(
	plugins: readonly { name: string }[] | undefined,
	routesDir: string,
): void {
	if (!plugins || plugins.some((p) => p.name === "pyreon")) return;
	// Only JSX needs the transform — a routes tree of plain `.ts` modules
	// (h() calls) builds without it, so don't refuse those.
	if (!hasJsxRouteFile(routesDir)) return;
	throw new Error(
		'[Pyreon] zero() needs the Pyreon JSX plugin. Add it BEFORE zero() in vite.config.ts:\n\n' +
			'  import pyreon from "@pyreon/vite-plugin"\n' +
			'  import zero from "@pyreon/zero/server"\n\n' +
			"  export default defineConfig({ plugins: [pyreon(), zero()] })\n",
	);
}

/**
 * The dev error overlay tells the user to "check the terminal" — so the
 * terminal must actually carry the error (source-mapped stack included).
 * @internal
 */
export function logDevSsrError(
	server: Pick<ViteDevServer, "config">,
	url: string | undefined,
	error: Error,
): void {
	server.config.logger.error(
		`[Pyreon] SSR error while rendering ${url ?? "/"}:\n${error.stack ?? error.message}`,
		{ error },
	);
}

/** `/api` or anything under it — the only place fs API routes can match. */
export function isApiPathname(pathname: string): boolean {
	return pathname === "/api" || pathname.startsWith("/api/");
}

/** Where a dev request's pipeline context is stashed for the page renderer. */
const DEV_PIPELINE_CTX = Symbol.for("pyreon.zero.devPipelineCtx");

type DevPipelineCtx = import("@pyreon/server").MiddlewareContext;

/**
 * Where a dev request that fell through the pipeline keeps the pipeline's
 * HANDLER scope (#5135). Production's `createServer` opens one scope for the
 * request and renders the page inside it; dev renders the page in a later
 * Connect middleware, so the scope stays open on the request until the page
 * render finishes it (`finishDevPage`), or until the response closes (any
 * other answer: Vite's SPA shell, the 404 page, a user's dev middleware).
 * Middleware and the page are then one request in dev as in production: an
 * error handler middleware registered hears the page render's errors, and a
 * per-visitor mark the render sets reaches the response.
 */
const DEV_HANDLER_SCOPE = Symbol.for("pyreon.zero.devHandlerScope");

function devHandlerScope(req: IncomingMessage): HandlerScope | undefined {
	return (req as unknown as Record<symbol, HandlerScope | undefined>)[DEV_HANDLER_SCOPE];
}

/** A pipeline answer leaves through the handler scope, as production's 405/204 does. */
function finishInScope(scope: HandlerScope | undefined, response: Response): Response {
	return scope === undefined ? response : scope.run(() => scope.finish(response));
}

/**
 * Keep the pipeline's handler scope on a request that fell through, for the
 * page render; released when the response closes at the latest (the page
 * render finishes it first).
 */
function keepDevHandlerScope(req: IncomingMessage, res: ServerResponse, scope: HandlerScope | undefined): void {
	if (scope === undefined) return;
	(req as unknown as Record<symbol, HandlerScope>)[DEV_HANDLER_SCOPE] = scope;
	res.once("close", () => scope.release());
}

/** Run `fn` (a page render) inside the request's handler scope, when the pipeline left one open. */
function inDevHandlerScope<T>(req: IncomingMessage, fn: () => Promise<T>): Promise<T> {
	const scope = devHandlerScope(req);

	return scope === undefined ? fn() : scope.run(fn);
}

/**
 * The page response's exit, production's `scope.finish` on dev's Node
 * response: a session used while the page rendered (after the pipeline's
 * headers were applied to `res`) makes it private, a request the render marked
 * per-visitor grants no shared cache permission, then the scope is released.
 * Call before the status line and headers are written.
 */
function finishDevPage(req: IncomingMessage, res: ServerResponse, noStore = false): void {
	const scope = devHandlerScope(req);
	const headers = scope?.run(_requestUsedSession) ? devPipelineCtx(req)?.headers : undefined;
	for (const name of ["cache-control", "vary"]) {
		const value = headers?.get(name);
		if (value) res.setHeader(name, value);
	}
	// After the session's headers, which would replace it. Then the visitor's mark on top, as in production.
	if (noStore) noStoreDevPage(res);
	if (scope?.perVisitor) privateDevHeaders(res, "locals", false);
	scope?.release();
}

/** The pipeline context the dev pipeline ran for this request, if any. */
export function devPipelineCtx(req: IncomingMessage): DevPipelineCtx | undefined {
	return (req as unknown as Record<symbol, DevPipelineCtx | undefined>)[DEV_PIPELINE_CTX];
}

/**
 * The dev page render's Request is the same visitor as the one the
 * pipeline's middleware saw: linked, so a loader's `getSession({ request })`
 * and `isPreview({ request })` find what the middleware keyed (#5173).
 * Returns what re-sends the pipeline's cookies: those written while the page
 * rendered (a loader's `session.set()`) land on its headers after they were
 * applied to `res`.
 */
function devPageVisitor(req: IncomingMessage, res: ServerResponse, webReq: Request): () => void {
	const ctx = devPipelineCtx(req);
	if (ctx === undefined) return () => {};
	_linkVisitorRequest(webReq, ctx.req);

	return () => {
		const cookies = ctx.headers.getSetCookie();
		if (cookies.length > 0) res.setHeader("set-cookie", cookies);
	};
}

let warnedEntryLoad = false;

const unknownEntryWarning = (entry: string): string =>
	`[Pyreon] zero dev: the default export of ${entry} is not a server of createServer, so its middleware is NOT applied in dev. ` +
	"Export what createServer({ … }) from @pyreon/zero/server returns. To keep a function of yours around it, export " +
	"wrapServer(server, yourFunction) from @pyreon/server.";

/**
 * The server entry's own `createServer({ middleware, actions })` — loaded
 * through Vite so dev applies the same security headers / auth the
 * production entry does. `undefined` when the app has no entry (zero then
 * generates the canonical one, which has no extra middleware).
 */
async function loadEntryPipelineOptions(
	server: ViteDevServer,
	root: string,
	config: ZeroConfig,
): Promise<PipelineParts | undefined> {
	// An edit can turn the entry into a file that is not used: `warnOnce` says so.
	const entry = findServerEntry(root, config, (text) => server.config.logger.warnOnce(text));
	if (!entry) return undefined;
	const file = join(root, entry);
	try {
		const mod = await ssrLoadModuleQuiet(server, file);
		const pipeline = zeroServerParts(mod.default)?.pipeline;
		if (!pipeline) server.config.logger.warnOnce(unknownEntryWarning(entry));

		return pipeline;
	} catch (err) {
		if (!warnedEntryLoad) {
			warnedEntryLoad = true;
			server.config.logger.error(
				`[Pyreon] zero dev: could not load ${relative(root, file)} — its middleware is NOT applied in dev:\n${
					err instanceof Error ? (err.stack ?? err.message) : String(err)
				}`,
			);
		}

		return undefined;
	}
}

/**
 * Node `IncomingMessage` → Web `Request` (body streamed, not buffered).
 * For a request no web `Request` can carry, the status to answer, as the
 * standalone runners do: 501 for its method, 400 when its Host forms no URL.
 */
function toWebRequest(req: IncomingMessage, target: string): Request | 400 | 501 {
	if (isUnsupportedMethod(req.method)) return 501;
	// Origin from Host, the request-target only as a PATH: resolving the
	// target against a base let `//other.host/x` choose the URL's origin,
	// which the server-action CSRF check compares against.
	const url = requestUrlFromTarget(target, `http://${req.headers.host ?? "localhost"}`);
	if (url === null) return 400;
	const method = (req.method ?? "GET").toUpperCase();
	const headers = new Headers();
	for (const [key, value] of Object.entries(req.headers)) {
		if (value !== undefined) {
			headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
		}
	}
	const init: RequestInit & { duplex?: "half" } = { method, headers };
	if (method !== "GET" && method !== "HEAD") {
		// `Readable.toWeb` returns Node's `node:stream/web` ReadableStream;
		// structurally identical to the DOM one — bridge via `unknown`.
		init.body = Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>;
		init.duplex = "half";
	}

	return new Request(url.href, init);
}

/**
 * A dev request that failed while it was being ANSWERED (a header Node
 * refuses, a throw in an answer handler): Vite's error handler answers it, or,
 * when the head is already out, the response is aborted. The last `.catch` of
 * every promise chain a dev middleware starts.
 */
function failDevAnswer(res: ServerResponse, next: (err?: unknown) => void, err: unknown): void {
	if (res.headersSent) res.destroy();
	else next(err);
}

/** Write a Web `Response` to the Node response, streaming the body. */
function sendWebResponse(res: ServerResponse, response: Response): void {
	res.statusCode = response.status;
	const cookies = response.headers.getSetCookie();
	response.headers.forEach((v, k) => {
		if (k !== "set-cookie") res.setHeader(k, v);
	});
	if (cookies.length > 0) res.setHeader("set-cookie", cookies);
	if (response.body) {
		// `pipeStreams` ends `res` on completion, cancels the body when the client
		// leaves, and aborts `res` when the body fails (`pipe` leaves that last
		// case to the caller).
		const body = Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream);
		pipeStreams(body, res, (err) => {
			if (err && err.code !== "ERR_STREAM_PREMATURE_CLOSE") {
				// oxlint-disable-next-line no-console
				console.error("[Pyreon] Response stream failed:", err);
			}
		});
	} else {
		res.end();
	}
}

/** Headers of the hooked dev 500 that describe its (empty) body, not the overlay sent instead. */
const DEV_FAILURE_OWN_HEADERS = new Set(["content-type", "content-length", "content-encoding"]);

/**
 * Dev request pipeline — the SAME `createRequestPipeline` production's
 * `createServer` builds (app middleware → route middleware → API routes →
 * server islands → `/_pyreon/data` → `/_zero/actions/*`), loaded through
 * Vite's SSR graph so the action / island registries are the ones the
 * route modules register into.
 *
 * Returns `true` when a middleware answered. On fall-through the context is
 * stashed on `req` so the dev page renderer applies the middleware's
 * response headers and `locals`, exactly as the production handler does.
 */
async function dispatchDevPipeline(
	server: ViteDevServer,
	root: string,
	config: ZeroConfig,
	req: IncomingMessage,
	res: ServerResponse,
	{ url: target, proxyOwned, ownedDownstream }: { url: string; proxyOwned: boolean; ownedDownstream: boolean },
): Promise<boolean> {
	// The entry first, as in production: an API route may import the server from
	// it (to purge a page), and the entry imports the API routes. Started from
	// the API routes, that cycle runs the entry before `apiRoutes` exists.
	const entryOptions = await loadEntryPipelineOptions(server, root, config);
	const [routesMod, mwMod, apiMod, pipelineMod] = await Promise.all([
		ssrLoadModuleQuiet(server, VIRTUAL_ROUTES_ID),
		ssrLoadModuleQuiet(server, VIRTUAL_MIDDLEWARE_ID),
		ssrLoadModuleQuiet(server, VIRTUAL_API_ROUTES_ID),
		ssrLoadModuleQuiet(server, "@pyreon/zero/pipeline"),
	]);
	const { createRequestPipeline, pageMethodResponse, readCarriedActionState, runRequestPipeline } =
		pipelineMod as unknown as typeof import("./pipeline");
	const pipeline = createRequestPipeline({
		// A no-JS action post re-renders its page through the dev renderer
		// directly — never back through this pipeline, whose middleware
		// already ran for the POST. The POST's locals + response headers are
		// restored from the pipeline module's own carried state (same module
		// instance the form-action middleware wrote to).
		renderActionPage: (getReq) =>
			renderDevActionPage(server, root, getReq, readCarriedActionState(getReq)),
		routes: (routesMod.routes ?? []) as import("@pyreon/router").RouteRecord[],
		// Production's config is the SERIALIZED one (code-valued options like
		// `zero({ middleware })` are dropped with a build warning) — dev uses
		// the same value so it cannot run middleware production never will.
		config: mergeServerConfig(serializeServerConfig(config).value, entryOptions?.config),
		routeMiddleware: (mwMod.routeMiddleware ?? []) as RouteMiddlewareEntry[],
		apiRoutes: (apiMod.apiRoutes ?? []) as ApiRouteEntry[],
		...(entryOptions?.middleware ? { middleware: entryOptions.middleware } : {}),
		...(entryOptions?.actions !== undefined ? { actions: entryOptions.actions } : {}),
		...(entryOptions?.serverIslands ? { serverIslands: entryOptions.serverIslands } : {}),
		proxied: proxyOwned,
	});

	const webReq = toWebRequest(req, target);
	if (typeof webReq === "number") {
		addConfigHeaders(resolveSecurity(config), req, res);
		res.statusCode = webReq;
		res.end(STATUS_CODES[webReq]);

		return true;
	}
	const url = new URL(webReq.url);
	const ctx: DevPipelineCtx = {
		req: webReq,
		url,
		path: url.pathname + url.search,
		headers: new Headers({ "Content-Type": "text/html; charset=utf-8" }),
		locals: _newLocals(),
		islandLocals: {},
	};
	// The socket peer, on the Request (read with `remoteAddress(req)`), never in `ctx.locals`: every locals key
	// reaches the page and makes it per-visitor (#5012).
	if (req.socket?.remoteAddress) (webReq as unknown as Record<symbol, unknown>)[Symbol.for("pyreon.remoteAddress")] = req.socket.remoteAddress;
	// This pipeline is the outermost entry in dev: it runs the request's
	// response hooks, as `createServer` does in production. A reported error
	// (a failed server action) reaches them marked as reported.
	claimResponseHooks(webReq);
	ctx.reportError = (err) => recordResponseError(webReq, err, true);

	// `/api/*` that no pipeline middleware, fs API route or page route claimed belongs to the user's own dev middleware
	// (`configureServer`, registered after Zero's) — the same W24 carve-out the SSR and 404 handlers apply. Answering
	// 405 here swallowed every non-GET to it (`POST /api/send` of a plugin-hosted backend).
	const apiOwnedDownstream =
		devPath(server, url.pathname).startsWith("/api/") && !(await pageRouteMatches(server, url.pathname).catch(() => false));
	// Response hooks (a logger, compression) see every dev response, as
	// production's `createServer` applies them: a pipeline answer here, a
	// failure here, and whatever answers a request that falls through (the
	// dev SSR render, Vite's SPA shell), observed when its response closes.
	let answered: Response | void;
	let scope: HandlerScope | undefined;
	try {
		answered = await runRequestPipeline(pipeline, ctx, (open) => {
			scope = open;
		});
	} catch (err) {
		recordResponseError(webReq, err);
		const failed = await applyResponseHooks(webReq, new Response(null, { status: 500 }));
		// The headers every answer carries (CORS, security headers) reach the
		// overlay's 500 as production's 500 carries them (#5179): a
		// cross-origin caller sees the failure, not a CORS block.
		failed.headers.forEach((value, name) => {
			// Never a cookie: the failure sets none of the visitor's, and `setHeader` would fold them.
			if (name !== "set-cookie" && !DEV_FAILURE_OWN_HEADERS.has(name)) res.setHeader(name, value);
		});
		throw err;
	}
	const response =
		answered ??
		// Nothing answered a non-GET/HEAD: production's handler replies
		// 405/204 here. Page form actions (a route `action` export or
		// `?_action=`) are pipeline middleware, so they answer first and
		// never reach this fallback, so dev must too — unless something that runs
		// after this middleware owns the URL, such as a vite `server.proxy`.
		(ownedDownstream || apiOwnedDownstream ? undefined : pageMethodResponse(webReq.method));
	if (response) {
		sendWebResponse(res, await applyResponseHooks(webReq, finishInScope(scope, response)));
		return true;
	}
	res.once("close", () => {
		void applyResponseHooks(webReq, new Response(null, { status: res.statusCode }));
	});
	(req as unknown as Record<symbol, DevPipelineCtx>)[DEV_PIPELINE_CTX] = ctx;
	keepDevHandlerScope(req, res, scope);
	setPageHeaders(res, ctx.headers);
	const isOfApp = isAppAnswer(devPath(server, url.pathname), req, proxyOwned);
	addWhenAnswered(res, (own) => (isOfApp ? _missingRequestHeaders(webReq, own) : []));

	return false;
}

/**
 * Headers a middleware set for the PAGE (CSP, cookies) apply to whatever
 * answers next: the dev SSR render or Vite's SPA shell.
 */
function setPageHeaders(res: ServerResponse, set: Headers): void {
	set.forEach((v, k) => {
		if (k !== "content-type" && k !== "set-cookie") res.setHeader(k, v);
	});
	const cookies = set.getSetCookie();
	if (cookies.length > 0) res.setHeader("set-cookie", cookies);
}

/**
 * Whether a page render that receives `locals` marks its request per-visitor:
 * the rule `provideRequestLocals` applies in production (a key set to a value,
 * framework keys excepted). Dev decides it here, from the same rule, before
 * a render starts, and for a no-JS action's re-render, which runs outside the
 * pipeline's handler scope. A page render inside the scope also marks it, and
 * `finishDevPage` applies that mark. A throwing getter counts (the render
 * then fails with its own `[Pyreon]` error).
 */
function localsMarkPage(locals: Record<string, unknown>): boolean {
	try {
		return _localsCarryVisitorData(locals);
	} catch {
		return true;
	}
}

/**
 * Production's one exit for a per-visitor page, on dev's Node response: the
 * headers the pipeline already set on `res` grant no shared-cache permission
 * (`Cache-Control: private`, every targeted CDN header removed,
 * `x-pyreon-per-visitor: locals`).
 */
function markDevPagePerVisitor(res: ServerResponse, locals: Record<string, unknown>): void {
	if (localsMarkPage(locals)) privateDevHeaders(res, "locals", false);
}

/** A page nobody may store: a guard decided it, or an `<ErrorBoundary>` rendered its fallback in it. */
const isForNobody = (page: { denied: boolean; showedFallback: boolean }): boolean => page.denied || page.showedFallback;

/**
 * A dev page nobody may store (`isForNobody`). Production answers it
 * `Cache-Control: no-store` with every shared-cache header removed (#5185);
 * dev's Node response gets the same.
 */
function noStoreDevPage(res: ServerResponse): void {
	privateDevHeaders(res, null, true);
}

/** A rendered dev page, with the cookies the render set. */
function sendDevPage(res: ServerResponse, result: { html: string; status: number }, sendCookies: () => void): void {
	res.statusCode = result.status;
	sendCookies();
	res.setHeader("Content-Type", "text/html; charset=utf-8");
	res.setHeader("Content-Length", Buffer.byteLength(result.html));
	res.end(result.html);
}

/** `_privateHeaders` on the headers already set on dev's Node response. */
function privateDevHeaders(res: ServerResponse, reason: "locals" | null, noStore: boolean): void {
	const headers = new Headers();
	for (const name of res.getHeaderNames()) {
		const value = res.getHeader(name);
		if (name !== "set-cookie" && value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : String(value));
	}
	const before = [...headers.keys()];
	_privateHeaders(headers, reason, noStore);
	for (const name of before) if (!headers.has(name)) res.removeHeader(name);
	// Built without `set-cookie` above: the response's own cookies stay as they are.
	headers.forEach((value, name) => {
		if (name !== "set-cookie") res.setHeader(name, value);
	});
}

/**
 * Dev page render for a no-JS action post's re-render — the dev twin of
 * production's re-render handler: renderSsr with the POST's restored
 * locals, answering with the headers its middleware set.
 */
async function renderDevActionPage(
	server: ViteDevServer,
	root: string,
	getReq: Request,
	state: { locals: Record<string, unknown>; headers: Headers } | undefined,
): Promise<Response> {
	const url = new URL(getReq.url);
	const result = await renderSsr(
		server,
		root,
		url.pathname + url.search,
		url.pathname,
		getReq,
		state?.locals,
	);
	const headers = new Headers(state?.headers);
	const perVisitor = state !== undefined && localsMarkPage(state.locals);
	const noStore = result !== null && result.kind === "html" && result.noStore;
	if (perVisitor || noStore) _privateHeaders(headers, perVisitor ? "locals" : null, noStore);
	if (result === null) return new Response("Not Found", { status: 404, headers });
	if (result.kind === "guardNotFound") {
		return new Response("Not Found", {
			status: 404,
			headers: { "Content-Type": "text/plain", "Cache-Control": "private, no-store" },
		});
	}
	if (result.kind === "redirect") {
		headers.set("Location", safeRedirectLocation(result.to, devRouteBase(server)));
		return new Response(null, { status: result.status, headers });
	}
	headers.set("Content-Type", "text/html; charset=utf-8");

	return new Response(result.html, { status: result.status, headers });
}

/**
 * Is `pathname` an islands-only page (`meta.hydrate: 'islands'` on its
 * resolved chain, the value `renderPage` keys on)? Read through the dev SSR
 * module graph, so it follows route edits like the render does.
 */
async function islandsOnlyPageRoute(
	server: ViteDevServer,
	pathname: string,
): Promise<boolean> {
	const mod = await ssrLoadModuleQuiet(server, VIRTUAL_ROUTES_ID);
	const router = (await ssrLoadModuleQuiet(
		server,
		"@pyreon/router",
	)) as unknown as typeof import("@pyreon/router");
	const resolved = router.resolveRoute(
		stripBase(pathname, { base: devRouteBase(server) }),
		mod.routes as import("@pyreon/router").RouteRecord[],
	);

	return resolved.matched.length > 0 && (resolved.meta as { hydrate?: unknown } | undefined)?.hydrate === "islands";
}

/**
 * Does `pathname` (with or without the base) match any PAGE route pattern in
 * the routes tree?
 * Shared by the dev SSR middleware's `/api/*` carve-out (PZ-11 — a page
 * route under `/api/` must keep dev SSR) and `handle404`'s "is this
 * actually a 404?" pre-check, so the two can never drift.
 */
async function pageRouteMatches(
	server: ViteDevServer,
	pathname: string,
): Promise<boolean> {
	const mod = await ssrLoadModuleQuiet(server, VIRTUAL_ROUTES_ID);
	const routes = mod.routes as Array<{ path?: string; children?: unknown[] }>;
	const path = stripBase(pathname, { base: devRouteBase(server) });

	return flattenRoutePatterns(routes).some((pattern) =>
		matchPattern(pattern, path),
	);
}

/**
 * 404 handler for unmatched URLs in dev. Three behaviours:
 *
 *   1. If the URL matches a real route pattern, return false (caller falls
 *      through to the next middleware — Vite's SPA shell etc.).
 *   2. Otherwise, try `renderSsr`. Even for `mode: 'ssg'` / `mode: 'spa'`
 *      apps (no upstream SSR middleware registered) this works in dev: the
 *      router's `findNotFoundFallback` (PR L5 / M1.2) walks the routes
 *      tree, finds a `notFoundComponent` (`_404.tsx` / `_not-found.tsx`)
 *      attached to the deepest matching parent layout, builds a synthetic
 *      chain `[...layouts, syntheticLeaf]`, and renderSsr produces 404
 *      HTML INSIDE the layout's chrome — matching what `dist/404.html`
 *      ships at build time.
 *   3. If renderSsr returns null (no `notFoundComponent` reachable from
 *      any layout), fall back to a bare static HTML page so the user
 *      gets SOMETHING.
 *
 * **Pre-fix this function ALWAYS emitted the bare static page in step 3**,
 * ignoring any user-provided `_404.tsx` / `_not-found.tsx`. For
 * `mode: 'ssr'` apps the upstream SSR middleware caught the 404 first
 * (so a `_404.tsx` worked there), but for `mode: 'ssg'` / `mode: 'spa'`
 * apps the SSR middleware never registered and unmatched URLs fell
 * through here directly — dev showed the bare fallback while the
 * SSG-built `dist/404.html` shipped the branded version. Production-
 * vs-dev drift; no warning.
 *
 * For `mode: 'ssr'` apps the upstream SSR middleware is still the
 * primary path (cheap when matched). renderSsr may be called twice on a
 * truly-unmatched URL (once by the upstream middleware, once here as
 * fallback). The duplicate cost is purely a no-op `resolveRoute` call
 * returning `matched: []` again — no extra render work.
 *
 * Returns true if the 404 was handled (response sent), false if the path
 * actually matches a route (caller continues to next middleware).
 */
async function handle404(
	server: import("vite").ViteDevServer,
	_routesDir: string,
	pathname: string,
	res: import("http").ServerResponse,
	root: string,
	originalUrl: string,
	req: IncomingMessage,
): Promise<boolean> {
	if (await pageRouteMatches(server, pathname)) {
		return false; // Route matches — not a 404
	}

	// Try the router-driven path: renderSsr → resolveRoute →
	// findNotFoundFallback. Returns layout-wrapped 404 HTML + status 404 if
	// any reachable `notFoundComponent` matches; returns null only when no
	// `_404.tsx` / `_not-found.tsx` exists anywhere in the routes tree.
	//
	// Try/catch protects against ssrLoadModule failures (e.g. the user's
	// `app.ts` has a syntax error in dev): we'd rather serve the bare
	// fallback than crash the 404 handler. The caller's error path catches
	// `next(err)` if renderSsr rejects in a way we can't recover from.
	try {
		// Inside the pipeline's handler scope when it left one open (#5135).
		const result = await inDevHandlerScope(req, () => renderSsr(server, root, originalUrl, pathname));
		// A loader-thrown redirect on the 404 path is nonsensical (skipLoaders
		// isn't set here, but the not-found probe rarely has loaders) — treat
		// anything that isn't rendered HTML as "fall through to the bare page".
		if (result !== null && result.kind === "html") {
			finishDevPage(req, res, result.noStore);
			res.statusCode = result.status;
			res.setHeader("Content-Type", "text/html; charset=utf-8");
			res.setHeader("Content-Length", Buffer.byteLength(result.html));
			res.end(result.html);

			return true;
		}
	} catch {
		// Fall through to bare HTML below.
	}

	// No `notFoundComponent` reachable + renderSsr returned null — emit a
	// minimal static page so the user gets SOMETHING. Apps that want
	// branded 404s should add `_404.tsx` (or `_not-found.tsx`) to their
	// routes tree.
	const html = await render404Page(undefined);

	res.statusCode = 404;
	res.setHeader("Content-Type", "text/html; charset=utf-8");
	res.setHeader("Content-Length", Buffer.byteLength(html));
	res.end(html);

	return true;
}

/**
 * Phase and route of a dev SSR failure, keyed by the thrown error. Weak, so
 * an entry lives exactly as long as the error object; nothing to evict.
 */
const devSsrErrorContext = new WeakMap<
	object,
	{ kind: "render" | "server"; route?: string }
>();

/**
 * Dev-mode SSR render pipeline. Returns the composed HTML string, or `null`
 * if the URL doesn't match any known route (caller falls through to the 404
 * middleware). Mirrors the production `createServer` flow:
 *   1. Load virtual:zero/routes + app.ts via Vite's ssrLoadModule
 *   2. Create a per-request router bound to the request URL
 *   3. Pre-run loaders for the matched route(s)
 *   4. Render app tree with head tag collection
 *   5. Serialize loader data into `window.__PYREON_LOADER_DATA__`
 *   6. Inject everything into the user's transformed index.html (so Vite
 *      still gets a chance to inject its HMR client + JSX runtime prelude)
 */
/**
 * The path a dev middleware compares with `/@…`, `/__…` and `/api/…`. Zero's
 * middlewares run before Vite takes its base off the URL, so it can stand in
 * front: `/app/@vite/client`.
 */
function devPath(server: ViteDevServer, url: string | undefined): string {
	return stripBase(url?.split("?")[0] ?? "/", server.config);
}

/**
 * Whether the dev server answers for `path` (see `devPath`) itself: with a
 * module (`/@vite/client`, `/@id/…`, `/@fs/…`) or a tool (`/__inspect/`).
 * Anything else with `/@` is a plugin's module (`/@react-refresh`) or a page
 * (`/@ada` of `[handle].tsx`), and only a page is asked for with `text/html`.
 */
function isDevServerPath(path: string, req: IncomingMessage): boolean {
	if (/^\/(?:@(?:vite|id|fs)\/|__)/.test(path)) return true;

	return path.startsWith("/@") && !(req.headers.accept ?? "").includes("text/html");
}

/**
 * Whether the app answers for `path`, as it does after the deploy: nothing
 * `server.proxy` forwards, and nothing of the dev server, whose tools are often
 * shown in a frame. `/@fs/` is a file of the app outside the root.
 */
function isAppAnswer(path: string, req: IncomingMessage, proxyOwned: boolean): boolean {
	return !proxyOwned && (!isDevServerPath(path, req) || path.startsWith("/@fs/"));
}

/** The route base the dev server renders under (`__ZERO_BASE__`). */
function devRouteBase(server: ViteDevServer): string {
	return viteRouteBase(server.config);
}

async function renderSsr(
	server: ViteDevServer,
	root: string,
	originalUrl: string,
	pathname: string,
	req?: Request,
	locals?: Record<string, unknown>,
): Promise<
	| { kind: "html"; html: string; status: number; noStore: boolean }
	| { kind: "redirect"; to: string; status: number }
	| { kind: "guardNotFound" }
	| null
> {
	const routesMod = await ssrLoadModuleQuiet(server, VIRTUAL_ROUTES_ID);
	const routes = routesMod.routes as Array<{
		path?: string;
		children?: unknown[];
	}>;

	// Read + transform index.html (Vite injects the HMR client / JSX prelude).
	// Cache the raw file content across requests; handleHotUpdate invalidates
	// on file change. Saves a disk read per SSR request in dev mode.
	if (_indexHtmlCache === null) {
		_indexHtmlCache = await readFile(join(root, "index.html"), "utf-8");
	}
	const template = await server.transformIndexHtml(
		originalUrl,
		_indexHtmlCache,
	);

	// Phase 1 (render-pipeline unification): the per-page render sequence is
	// the SHARED `renderPage` from @pyreon/server — the same function the
	// production handler and the SSG prerender entry run. Dev only supplies
	// the app/router and composes into the Vite-transformed template.
	//
	// Both `@pyreon/server` and `@pyreon/zero/server` load through Vite's SSR
	// module graph (`ssrLoadModule`) so the `@pyreon/core` / `@pyreon/router` /
	// `@pyreon/head` instances renderPage imports are the SAME instances the
	// user's route components see. A direct Node `import("@pyreon/server")`
	// would resolve those packages via Node's module graph, producing
	// duplicate context registries that never connect (the documented
	// dual-instance hazard — same reason `createApp` loads via ssrLoadModule).
	//
	// Don't auto-load `_layout.tsx` as an outer Layout — fs-router already
	// emits it as a parent route in the matched chain; wrapping again double-
	// mounts (duplicate <nav>, hydration mismatches; see app.ts:createApp).
	const serverPkg = (await ssrLoadModuleQuiet(
		server,
		"@pyreon/server",
	)) as unknown as typeof import("@pyreon/server");
	// `@pyreon/zero/app` — just `createApp`. Loading `@pyreon/zero/server` here
	// pulled the whole server package (vite plugins, SSG, ISR, fonts, OG
	// images, zod, vite itself) into the dev SSR graph for one function:
	// measured 141 modules against 68, plus a font-fallback warning in every
	// dev session.
	const appMod = (await ssrLoadModuleQuiet(
		server,
		"@pyreon/zero/app",
	)) as unknown as typeof import("./app");
	// The router's URL carries the QUERY, exactly as the production handler's
	// (`url.pathname + url.search`): loaders, `useSearch` and a <Form>'s
	// query-preserving action all read it. Pathname-only here made dev render
	// every page as if its query were empty — an SSR/hydration mismatch.
	// The ROUTE base, from the same define the client and the SSG entry read
	// (set in `configResolved`). zero's SSR middleware is registered BEFORE
	// Vite's base middleware, so `pathname` normally still carries the base;
	// `stripBase` below accepts it with or without. Without the base here
	// every dev-rendered link dropped it (`<a href="/about">` under
	// `--base /blog/`), every page rendered the loading fallback, and the
	// hydrated client, which does have it, disagreed with the server HTML.
	const routeBase = devRouteBase(server);
	const appPath = stripBase(pathname, { base: routeBase }) + (req ? new URL(req.url).search : "");
	const { App, router: routerInst } = appMod.createApp({
		routes: routes as import("@pyreon/router").RouteRecord[],
		routerMode: "history",
		// The router strips its base from `url`: always hand it the base-ful form,
		// so it is at exactly the path `renderPage` preloads.
		url: routeBase.replace(/\/+$/, "") + appPath,
		...(routeBase !== "/" ? { base: routeBase } : {}),
		// As the production handler: a guard's `notFound()` renders the app's
		// not-found page (#5114), in one run of the navigation's steps.
		guardNotFound: guardNotFoundPages(),
	});

	// M1.2 — Unmatched URLs no longer bail to a static 404 page here; the
	// router's `resolveRoute` (PR L5) builds a synthetic `notFoundComponent`
	// chain with `isNotFound: true` and the render produces 404 HTML inside
	// the layout chrome. `bailOnUnmatched` covers the remaining case (no
	// reachable `notFoundComponent` → `matched` stays empty → fall through
	// to `handle404`'s static fallback).
	// Dev error overlay: remember whether the failure came after the preload
	// (loaders, lazy route modules) finished — then it is the render — and
	// which route matched. A loader failure is tagged by the router itself.
	let preloaded = false;
	const devRouter = routerInst as unknown as DevRouterView;

	let result: Awaited<ReturnType<typeof serverPkg.renderPage>>;
	try {
		result = await serverPkg.renderPage(
			App as Parameters<typeof serverPkg.renderPage>[0],
			routerInst as Parameters<typeof serverPkg.renderPage>[1],
			// The router strips its base from `url`; renderPage preloads and
			// matches the path it is given, so that must be base-less too
			// (`/blog/about` matched nothing, and dev rendered the loading
			// fallback for every page under a base).
			appPath,
			{
				...(req ? { request: req } : {}),
				...(locals ? { locals } : {}),
				bailOnUnmatched: true,
				onPreloaded: () => {
					preloaded = true;
				},
			},
		);
	} catch (err) {
		if (typeof err === "object" && err !== null) {
			let route: string | undefined;
			try {
				route = devRoutePath(devRouter);
			} catch {
				route = undefined;
			}
			devSsrErrorContext.set(err, {
				kind: preloaded ? "render" : "server",
				...(route ? { route } : {}),
			});
		}
		throw err;
	}

	// A page its `search` refuses: production's not-found page, which here says
	// why (`appPath` has a route, so nobody would look for a missing one).
	const notFound = result.kind === "unmatched" || (result.kind === "html" && result.status === 404);
	const problem = notFound ? await searchProblem(server, appPath, routes as import("@pyreon/router").RouteRecord[]) : undefined;
	if (result.kind === "unmatched") {
		if (problem === undefined) return null;

		return { kind: "html", html: withDevNote(await render404Page(undefined), problem), status: 404, noStore: false };
	}
	// A guard's or route middleware's `notFound()` the app has no not-found
	// page for (caught in renderPage's preload step): the production
	// handler's bare 404.
	if (result.kind === "guardNotFound") return { kind: "guardNotFound" };
	if (result.kind === "redirect") {
		// Surface the loader-thrown `redirect()` AS DATA — the dev middleware
		// (the caller) converts it to a real HTTP Location response, exactly
		// as it did pre-unification when the throw propagated as a rejection.
		// (The first unification cut returned a meta-refresh page here, which
		// REGRESSED the redirect-status contract — caught by the cpa e2e's
		// permanent-redirect spec: 200-with-meta-refresh instead of 308.)
		return { kind: "redirect", to: result.to, status: result.status };
	}

	// FUNCTION replacements — a string replacement interprets `$$` / `$&` /
	// `$'` / `` $` `` inside the rendered page (see `fillDevTemplate`).
	const html = fillDevTemplate(template, result);

	return {
		kind: "html",
		html: problem === undefined ? html : withDevNote(html, problem),
		status: result.status,
		noStore: isForNobody(result),
	};
}

/** Why the route at `path` refuses its query, read with the router the page was rendered with. */
async function searchProblem(server: ViteDevServer, path: string, routes: import("@pyreon/router").RouteRecord[]): Promise<string | undefined> {
	const router = (await ssrLoadModuleQuiet(server, "@pyreon/router/internal")) as unknown as typeof import("@pyreon/router/internal");

	return router._searchProblem(path, routes);
}

/** Development: `html` with `note` at its end, outside the app. */
function withDevNote(html: string, note: string): string {
	const text = note.replace(/&/g, "&amp;").replace(/</g, "&lt;");
	const tag = `<pre data-pyreon-dev-note style="white-space:pre-wrap;margin:1rem;padding:1rem;border:1px solid">${text}</pre>`;
	const end = html.lastIndexOf("</body>");

	return end === -1 ? html + tag : html.slice(0, end) + tag + html.slice(end);
}

/**
 * A guard's or route middleware's `notFound()` (renderPage's
 * `{ kind: 'guardNotFound' }`): the same bare answer as production
 * (`createHandler`), never cached.
 */
function endGuardNotFound(res: import("node:http").ServerResponse): void {
	res.statusCode = 404;
	res.setHeader("Content-Type", "text/plain");
	res.setHeader("Cache-Control", "private, no-store");
	res.end("Not Found");
}

/**
 * Fill the dev SSR template's three Pyreon placeholders with a rendered
 * page. Uses replacer FUNCTIONS, never string replacements: with a string
 * replacement `String.prototype.replace` interprets `$$`, `$&`, `` $` ``,
 * `$'` and `$n` even for a literal search, so a page containing
 * `cost $$5 and $' tail` rendered `$5` plus a copy of the template tail.
 *
 * @internal exported for tests
 */
export function fillDevTemplate(
	template: string,
	result: {
		head: string;
		appHtml: string;
		loaderScript: string;
		htmlAttrs?: Record<string, string> | undefined;
		bodyAttrs?: Record<string, string> | undefined;
	},
): string {
	// `useHead({ htmlAttrs, bodyAttrs })` into the template's own tags first,
	// as production does (`injectIntoTemplate`, `processCompiledTemplate`).
	return applyDocumentAttrs(template, result.htmlAttrs, result.bodyAttrs)
		.replace("<!--pyreon-head-->", () => result.head)
		.replace("<!--pyreon-app-->", () => result.appHtml)
		.replace("<!--pyreon-scripts-->", () => result.loaderScript);
}

/**
 * Extract all URL patterns from a nested route tree.
 *
 * The fs-router emits ABSOLUTE paths for every route, including grandchildren —
 * `{ path: "/app/dashboard" }` not `{ path: "dashboard" }`. The matcher reads
 * each route's `path` as-is; no prefix accumulation. Pre-fix, this function
 * concatenated `${prefix}${route.path}` which produced patterns like
 * `///app/app/dashboard` (prefix `'/app'` + path `'/app/dashboard'`). After
 * `path.split('/').filter(Boolean)` those became `['app', 'app', 'dashboard']`
 * — which can't match a real `/app/dashboard` request — so dev-server returned
 * 404 for every nested-layout route. Re-enables the nested-layout specs
 * that rely on `/app/*` routing.
 */
function flattenRoutePatterns(
	routes: Array<{ path?: string; children?: unknown[] }>,
): string[] {
	const patterns: string[] = [];
	for (const route of routes) {
		if (!route.path) continue;
		patterns.push(route.path);
		if (route.children) {
			patterns.push(
				...flattenRoutePatterns(
					route.children as Array<{ path?: string; children?: unknown[] }>,
				),
			);
		}
	}

	return patterns;
}

/** What the dev error overlay reads of the request's router. */
interface DevRouterView {
	currentRoute?: () => { matched?: Array<{ path?: string }> } | undefined;
	_routeAtPath?: () => { matched?: Array<{ path?: string }> } | undefined;
}

/**
 * The matched route the overlay names: the route at the path, ungated (a
 * guard-denied page hides its chain from `currentRoute()`).
 */
function devRoutePath(router: DevRouterView): string | undefined {
	const read = router._routeAtPath ?? router.currentRoute;

	return read?.()?.matched?.at(-1)?.path;
}
