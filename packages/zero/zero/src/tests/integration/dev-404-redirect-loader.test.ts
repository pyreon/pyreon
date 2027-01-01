/**
 * Regression test: dev 404 in `mode: 'ssg'` when the parent layout's
 * loader throws `redirect()`.
 *
 * The fix delegates `handle404` to `renderSsr`, which calls
 * `preloadRoute(router, pathname)`. It runs parent-layout loaders for the
 * matched (synthetic 404) chain. If the loader throws `redirect()`, the
 * error must propagate cleanly — same as the existing `mode: 'ssr'`
 * dev path, same as production runtime SSR.
 *
 * Behavior expected (matching `mode: 'ssr'` dev and the production handler):
 *   - The redirect-throwing loader fires on the unmatched URL.
 *   - The answer is that redirect: its status and its `Location`.
 *
 * The user's `_404` component MUST NOT render (the loader's redirect must
 * short-circuit before the synthetic leaf gets a chance). If a future change
 * accidentally suppressed the loader execution, the `_404` would render and
 * the test would fail with `expected '...should NOT be visible...' to not
 * appear`.
 *
 * This documents the current contract: dev `ssg`/`spa` 404 paths run
 * parent-layout loaders, matching `ssr` dev + production SSR.
 */
import { resolve } from "node:path";
import pyreon from "@pyreon/vite-plugin";
import { createServer, type ViteDevServer } from "vite";
import { testCacheDir } from "../vite-test-cache";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zeroPlugin } from "../../vite-plugin";
import {
	DEV_SERVER_BOOT_TIMEOUT_MS,
	DEV_SERVER_TEST_TIMEOUT_MS,
	devFetch,
} from "./dev-server-budget";

const FIXTURE_DIR = resolve(import.meta.dirname, "fixture-redirect-loader-404");

let server: ViteDevServer;
let baseUrl: string;

// Snapshot for the failure message — a thunk, so it costs nothing on the
// passing path and only runs when a request has already failed.
const state = () =>
	`baseUrl=${baseUrl} listening=${Boolean(server?.httpServer?.listening)}`;

beforeAll(async () => {
	server = await createServer({
		cacheDir: testCacheDir(),
		root: FIXTURE_DIR,
		configFile: false,
		plugins: [pyreon(), zeroPlugin({ mode: "ssg" })],
		resolve: { conditions: ["bun"] },
		ssr: { resolve: { conditions: ["bun"] } },
		optimizeDeps: {
			exclude: [
				"@pyreon/core",
				"@pyreon/reactivity",
				"@pyreon/router",
				"@pyreon/runtime-dom",
				"@pyreon/runtime-server",
				"@pyreon/head",
				"@pyreon/server",
				"@pyreon/vite-plugin",
			],
		},
		server: { port: 0 },
		logLevel: "silent",
	});
	await server.listen();
	const address = server.httpServer?.address();
	if (address && typeof address === "object") {
		baseUrl = `http://localhost:${address.port}`;
	}
}, DEV_SERVER_BOOT_TIMEOUT_MS);

afterAll(async () => {
	await server?.close();
});

describe("dev 404 — parent layout loader throws redirect()", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
	it("layout loader fires on unmatched URL — _404 component never renders", async () => {
		const res = await devFetch(
			`${baseUrl}/this-doesnt-exist`,
			"unmatched URL whose layout loader throws redirect()",
			{
				redirect: "manual", // we want to see the raw response, not follow
				observe: state,
			},
		);
		const html = await res.text();
		// Critical anti-assertion: if the layout loader's `throw redirect()`
		// was suppressed, the synthetic _404 chain would render and this
		// content would appear. It MUST NOT.
		expect(html).not.toContain("should NOT be visible (loader redirects first)");
	});

	it("the answer is the redirect of the loader", async () => {
		const res = await devFetch(
			`${baseUrl}/protected-page-that-doesnt-exist`,
			"redirect-throwing loader must not expose the _404 body",
			{ redirect: "manual", observe: state },
		);
		expect(await res.text()).not.toContain("should NOT be visible");
		expect([res.status, res.headers.get("location")]).toEqual([307, "/login"]);
	});
});
