import { resolve } from "node:path";
import pyreon from "@pyreon/vite-plugin";
import { createServer, type ViteDevServer } from "vite";
import { testCacheDir } from "../vite-test-cache";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderErrorOverlay } from "../../error-overlay";
import { render404Page } from "../../not-found";
import { zeroPlugin } from "../../vite-plugin";
import {
	DEV_SERVER_BOOT_TIMEOUT_MS,
	DEV_SERVER_TEST_TIMEOUT_MS,
	devFetch,
	devServerOp,
} from "./dev-server-budget";

const FIXTURE_DIR = resolve(import.meta.dirname, "fixture");

let server: ViteDevServer;
let baseUrl: string;

// Snapshot for the failure message — a thunk, so it costs nothing on the
// passing path and only runs when an operation has already failed.
const state = () =>
	`baseUrl=${baseUrl} listening=${Boolean(server?.httpServer?.listening)}`;

beforeAll(async () => {
	server = await createServer({
		cacheDir: testCacheDir(),
		root: FIXTURE_DIR,
		configFile: false, // Don't load vite.config.ts — configure inline
		plugins: [pyreon(), zeroPlugin({ mode: "ssr" })],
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

describe("SSR integration", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
	it("boots the Vite dev server", () => {
		expect(baseUrl).toBeDefined();
		expect(baseUrl).toMatch(/^http:\/\/localhost:\d+$/);
	});

	it("resolves virtual:zero/routes module", async () => {
		const mod = await devServerOp(
			"ssrLoadModule virtual:zero/routes (first load — transforms the graph)",
			() => server.ssrLoadModule("virtual:zero/routes"),
			{ observe: state },
		);
		expect(mod.routes).toBeDefined();
		expect(Array.isArray(mod.routes)).toBe(true);
		expect(mod.routes.length).toBeGreaterThan(0);
	});

	it("generates routes for fixture pages", async () => {
		const mod = await devServerOp(
			"ssrLoadModule virtual:zero/routes (fixture page routes)",
			() => server.ssrLoadModule("virtual:zero/routes"),
			{ observe: state },
		);
		const paths = flattenPaths(mod.routes);
		expect(paths).toContain("/");
		expect(paths).toContain("/about");
	});

	it("generates route for dynamic [id] param", async () => {
		const mod = await devServerOp(
			"ssrLoadModule virtual:zero/routes (dynamic [id] route)",
			() => server.ssrLoadModule("virtual:zero/routes"),
			{ observe: state },
		);
		const paths = flattenPaths(mod.routes);
		expect(paths.some((p: string) => p.includes(":id"))).toBe(true);
	});

	it("wires renderMode into route meta", async () => {
		const mod = await devServerOp(
			"ssrLoadModule virtual:zero/routes (renderMode meta)",
			() => server.ssrLoadModule("virtual:zero/routes"),
			{ observe: state },
		);
		const route = mod.routes.find((r: { path: string }) => r.path === "/");
		expect(route).toBeDefined();
		expect(route.meta).toBeDefined();
	});

	it("serves index.html on GET /", async () => {
		const res = await devFetch(`${baseUrl}/`, "GET / (index.html)", {
			observe: state,
		});
		expect(res.status).toBe(200);
		const html = await res.text();
		expect(html).toContain('<div id="app">');
	});

	it("serves the about page", async () => {
		const res = await devFetch(`${baseUrl}/about`, "GET /about", { observe: state });
		expect(res.status).toBe(200);
		const html = await res.text();
		expect(html).toContain("<!DOCTYPE html>");
	});

	it("returns HTML for dynamic routes", async () => {
		const res = await devFetch(`${baseUrl}/users/42`, "GET /users/42 (dynamic route)", {
			observe: state,
		});
		expect(res.status).toBe(200);
		const html = await res.text();
		expect(html).toContain('<div id="app">');
	});

	it("loads virtual modules via plugin resolveId", async () => {
		const resolved = await devServerOp(
			"pluginContainer.resolveId virtual:zero/routes",
			() => server.pluginContainer.resolveId("virtual:zero/routes"),
			{ observe: state },
		);
		expect(resolved).toBeTruthy();
		expect(resolved?.id).toContain("virtual:zero/routes");
	});

	it("generates API route module for fixture", async () => {
		const { scanRouteFiles } = await import("../../fs-router");
		const { generateApiRouteModule } = await import("../../api-routes");
		const routesDir = resolve(FIXTURE_DIR, "src/routes");
		const files = await scanRouteFiles(routesDir);
		const code = generateApiRouteModule(files, routesDir);
		expect(code).toContain("/api/health");
		expect(code).toContain("apiRoutes");
	});

	it("generates middleware module for fixture", async () => {
		const { generateMiddlewareModule, scanRouteFiles } = await import(
			"../../fs-router"
		);
		const routesDir = resolve(FIXTURE_DIR, "src/routes");
		const files = await scanRouteFiles(routesDir);
		const code = generateMiddlewareModule(files, routesDir);
		expect(code).toContain("routeMiddleware");
	});

	// ─── 404 handling ──────────────────────────────────────────────────────────

	it("returns 404 status for unknown routes", async () => {
		const res = await devFetch(
			`${baseUrl}/this-route-does-not-exist`,
			"GET an unknown route (expects 404)",
			{ observe: state },
		);
		expect(res.status).toBe(404);
		const html = await res.text();
		// Dev mode returns a static 404 page (component SSR requires document)
		expect(html).toContain("404");
		expect(html).toContain("Not Found");
	});

	it("returns 404 with proper HTML structure", async () => {
		const res = await devFetch(
			`${baseUrl}/nonexistent/deeply/nested/path`,
			"GET a deeply-nested unknown route",
			{ observe: state },
		);
		expect(res.status).toBe(404);
		const html = await res.text();
		expect(html).toContain("<!DOCTYPE html>");
		expect(html).toContain("404");
	});

	it("returns 200 for known routes (not 404)", async () => {
		const aboutRes = await devFetch(`${baseUrl}/about`, "GET /about (known route, 1 of 2)", {
			observe: state,
		});
		expect(aboutRes.status).toBe(200);

		const homeRes = await devFetch(`${baseUrl}/`, "GET / (known route, 2 of 2)", {
			observe: state,
		});
		expect(homeRes.status).toBe(200);
	});

	// ─── Error handling ────────────────────────────────────────────────────────

	it("generates routes for the broken page fixture", async () => {
		const mod = await devServerOp(
			"ssrLoadModule virtual:zero/routes (broken page fixture)",
			() => server.ssrLoadModule("virtual:zero/routes"),
			{ observe: state },
		);
		const paths = flattenPaths(mod.routes);
		expect(paths).toContain("/broken");
	});

	it("broken route surfaces SSR error via the dev error overlay", async () => {
		// In `mode: "ssr"` dev, the zero plugin actually server-renders each
		// matched route. A component that throws produces a 500 with the dev
		// error overlay page (not the SPA shell).
		const res = await devFetch(`${baseUrl}/broken`, "GET /broken (expects the SSR error overlay)", {
			observe: state,
		});
		expect(res.status).toBe(500);
		const html = await res.text();
		// The render phase and the matched route, from the dev SSR pipeline.
		expect(html).toContain('<span class="pz-chip">Server render failed</span>');
		expect(html).toContain("/broken · SSR");
		expect(html).toContain("Intentional SSR error for testing");
		// The first app frame, source-mapped, with its code frame read from disk.
		expect(html).toContain("src/routes/broken.tsx:");
		expect(html).toContain("throw new Error(&#39;Intentional SSR error for testing&#39;)");
		expect(html).toContain('role="alertdialog"');
	});

	it("renders route HTML server-side (not just the SPA shell)", async () => {
		// The zero dev SSR middleware should produce fully rendered markup
		// before the client entry runs. This separates true SSR from the old
		// "serve index.html + hydrate on client" dev behavior.
		const homeRes = await devFetch(`${baseUrl}/`, "GET / server-rendered markup (1 of 2)", {
			observe: state,
		});
		expect(homeRes.status).toBe(200);
		const homeHtml = await homeRes.text();
		expect(homeHtml).toContain("Hello from Zero");

		const userRes = await devFetch(
			`${baseUrl}/users/42`,
			"GET /users/42 server-rendered markup + loader data (2 of 2)",
			{ observe: state },
		);
		expect(userRes.status).toBe(200);
		const userHtml = await userRes.text();
		// Loader data flows through to the server-rendered markup
		expect(userHtml).toContain("User 42");
		// And is embedded for client hydration
		expect(userHtml).toContain("__PYREON_LOADER_DATA__");
	});

	// ─── API routes ────────────────────────────────────────────────────────────

	it("serves API routes and returns JSON", async () => {
		const { generateApiRouteModule } = await import("../../api-routes");
		const { scanRouteFiles } = await import("../../fs-router");
		const routesDir = resolve(FIXTURE_DIR, "src/routes");
		const files = await scanRouteFiles(routesDir);
		const code = generateApiRouteModule(files, routesDir);
		expect(code).toContain("/api/health");
		expect(code).toContain("apiRoutes");

		const mod = await devServerOp(
			"ssrLoadModule virtual:zero/api-routes",
			() => server.ssrLoadModule("virtual:zero/api-routes"),
			{ observe: state },
		);
		expect(mod.apiRoutes).toBeDefined();
		expect(Array.isArray(mod.apiRoutes)).toBe(true);
		const healthRoute = mod.apiRoutes.find(
			(r: { pattern: string }) => r.pattern === "/api/health",
		);
		expect(healthRoute).toBeDefined();
		expect(healthRoute.module.GET).toBeTypeOf("function");
	});

	// ─── Static assets ────────────────────────────────────────────────────────

	it("serves static assets (index.html exists)", async () => {
		const res = await devFetch(`${baseUrl}/`, "GET / (static asset serving)", {
			observe: state,
		});
		expect(res.status).toBe(200);
		const html = await res.text();
		expect(html).toContain("<!DOCTYPE html>");
		expect(html).toContain('<meta charset="UTF-8">');
		expect(html).toContain("<title>");
	});
});

// ─── Error overlay middleware — unit tests ────────────────────────────────────

describe("error overlay middleware", () => {
	it("renderErrorOverlay produces HTML with error details", () => {
		const error = new Error("Component render failed");
		error.stack =
			"Error: Component render failed\n    at render (src/App.tsx:15:3)";
		const html = renderErrorOverlay(error);
		expect(html).toContain("Component render failed");
		expect(html).toContain("Server error");
		expect(html).toContain("Pyreon Zero");
		expect(html).toContain("src/App.tsx:15:3");
	});

	it("produces a complete HTML document with error badge", () => {
		const error = new Error("SSR crash");
		const html = renderErrorOverlay(error);
		expect(html).toMatch(/^<!DOCTYPE html>/);
		expect(html).toContain("</html>");
		expect(html).toContain("Server error");
		expect(html).toContain("(dev)");
		expect(html).toContain("SSR crash");
	});

	it("simulates the error middleware flow with mock request/response", () => {
		// Simulate what the vite-plugin error overlay middleware does:
		// 1. An SSR error occurs
		// 2. The middleware catches it
		// 3. It renders the error overlay HTML
		// 4. It sends a 500 response

		const error = new Error("Intentional SSR error for testing");
		error.stack =
			"Error: Intentional SSR error for testing\n    at Broken (broken.tsx:2:3)";

		// Simulate server.ssrFixStacktrace (it mutates the error stack in place)
		// In production this maps compiled positions to source positions
		const fixedError = error;

		const html = renderErrorOverlay(fixedError);

		// Create a mock response object
		const headers: Record<string, string | number> = {};
		let responseBody = "";

		const mockRes = {
			statusCode: 200,
			setHeader(key: string, value: string | number) {
				headers[key] = value;
			},
			end(body: string) {
				responseBody = body;
			},
		};

		// Simulate the middleware error handler
		mockRes.statusCode = 500;
		mockRes.setHeader("Content-Type", "text/html; charset=utf-8");
		mockRes.setHeader("Content-Length", Buffer.byteLength(html));
		mockRes.end(html);

		expect(mockRes.statusCode).toBe(500);
		expect(headers["Content-Type"]).toBe("text/html; charset=utf-8");
		expect(responseBody).toContain("Server error");
		expect(responseBody).toContain("Intentional SSR error for testing");
		expect(responseBody).toContain("broken.tsx:2:3");
	});
});

// ─── 404 rendering — unit tests ─────────────────────────────────────────────

describe("render404Page", () => {
	it("renders default 404 page when no component provided", async () => {
		const html = await render404Page(undefined);
		expect(html).toContain("<!DOCTYPE html>");
		expect(html).toContain("404");
		expect(html).toContain("Not Found");
	});

	it("renders custom component as 404 page", async () => {
		const { h } = await import("@pyreon/core");
		const Custom = () => h("div", null, "Custom 404 content");
		const html = await render404Page(Custom);
		expect(html).toContain("Custom 404 content");
		expect(html).toContain("<!DOCTYPE html>");
	});

	it("injects into template when template has pyreon-app placeholder", async () => {
		const template =
			'<!DOCTYPE html><html><body><div id="app"><!--pyreon-app--></div></body></html>';
		const html = await render404Page(undefined, template);
		expect(html).toContain('<div id="app">');
		expect(html).toContain("404");
		expect(html).not.toContain("<!--pyreon-app-->");
	});

	// ─── 404 noindex enforcement — claim-3 from render-modes audit ──────────
	//
	// The framework KNOWS it's emitting a 404. The `<Meta>` component
	// default of `'index, follow'` is correct for regular pages but
	// actively wrong here. `ensureNoindexMeta` INJECTS the noindex tag when
	// absent AND OVERRIDES an index-permitting robots meta (the `<Meta>`
	// default / explicit `index, follow` / `all`) — a 404 is never
	// indexable. A deliberate `noindex`/`none` directive still wins. See
	// `not-found.ts:ensureNoindexMeta` for the contract.

	it("default 404 carries noindex,nofollow robots meta in the rendered head", async () => {
		const html = await render404Page(undefined);
		expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
		// Sanity — the meta is INSIDE <head>, not floating in <body>
		const headEndIdx = html.indexOf("</head>");
		const robotsIdx = html.indexOf('name="robots"');
		expect(robotsIdx).toBeGreaterThan(-1);
		expect(robotsIdx).toBeLessThan(headEndIdx);
	});

	it("custom 404 component with no Meta gets noindex,nofollow auto-injected", async () => {
		const { h } = await import("@pyreon/core");
		const Custom = () => h("div", null, "Bare 404 content");
		const html = await render404Page(Custom);
		expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
		expect(html).toContain("Bare 404 content");
	});

	it("deliberate noindex robots meta is preserved (does NOT clobber)", async () => {
		// A sophisticated app emits `<Meta robots="noindex, nofollow,
		// noarchive">` — that already prevents indexing, so the framework
		// leaves it exactly as-is (never strips the extra `noarchive`).
		const template =
			'<!DOCTYPE html><html><head><meta name="robots" content="noindex, nofollow, noarchive"></head><body><!--pyreon-app--></body></html>';
		const html = await render404Page(undefined, template);
		expect(html).toContain('<meta name="robots" content="noindex, nofollow, noarchive">');
		// No double-injection — the existing directive is the only one.
		const robotsMetaCount = (html.match(/name="robots"/g) ?? []).length;
		expect(robotsMetaCount).toBe(1);
	});

	it("`none` shorthand is preserved (≡ noindex,nofollow per robots spec)", async () => {
		const template =
			'<!DOCTYPE html><html><head><meta name="robots" content="none"></head><body><!--pyreon-app--></body></html>';
		const html = await render404Page(undefined, template);
		expect(html).toContain('<meta name="robots" content="none">');
		expect((html.match(/name="robots"/g) ?? []).length).toBe(1);
	});

	// The core bokisch.com regression (0.27.1): a `_404.tsx` using `<Meta>`
	// (no explicit robots) emits the component default `index, follow`, which
	// the old "bail if any robots meta exists" contract passed straight
	// through — shipping an INDEXABLE 404. The framework now OVERRIDES it.
	it("`<Meta>` default `index, follow` is OVERRIDDEN to noindex on a 404", async () => {
		const template =
			'<!DOCTYPE html><html><head><meta name="robots" content="index, follow"></head><body><!--pyreon-app--></body></html>';
		const html = await render404Page(undefined, template);
		expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
		expect(html).not.toContain('content="index, follow"');
		// Exactly one robots meta — overwrite, not append.
		expect((html.match(/name="robots"/g) ?? []).length).toBe(1);
	});

	it("single-quote `all` shorthand is OVERRIDDEN (covers both quote styles)", async () => {
		// `all` ≡ `index, follow` — index-permitting, so it's overridden.
		// Also exercises the single-quote attribute detection path.
		const template =
			"<!DOCTYPE html><html><head><meta name='robots' content='all'></head><body><!--pyreon-app--></body></html>";
		const html = await render404Page(undefined, template);
		expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
		expect(html).not.toContain("content='all'");
		expect((html.match(/name=['"]robots['"]/g) ?? []).length).toBe(1);
	});

	it("ensureNoindexMeta is idempotent (calling twice = same output)", async () => {
		const { ensureNoindexMeta } = await import("../../not-found");
		const once = ensureNoindexMeta(
			'<!DOCTYPE html><html><head><title>Bare</title></head><body></body></html>',
		);
		const twice = ensureNoindexMeta(once);
		expect(once).toBe(twice);
		const robotsMetaCount = (once.match(/name="robots"/g) ?? []).length;
		expect(robotsMetaCount).toBe(1);
	});

	it("ensureNoindexMeta is safe on body-only fragments (no </head>)", async () => {
		const { ensureNoindexMeta } = await import("../../not-found");
		const fragment = "<div>just a body fragment</div>";
		// Returns input unchanged — does NOT emit a stray <meta> outside
		// any document structure.
		expect(ensureNoindexMeta(fragment)).toBe(fragment);
	});
});

function flattenPaths(
	routes: Array<{ path?: string; children?: unknown[] }>,
): string[] {
	const paths: string[] = [];
	for (const r of routes) {
		if (r.path) paths.push(r.path);
		if (r.children) paths.push(...flattenPaths(r.children as typeof routes));
	}
	return paths;
}
