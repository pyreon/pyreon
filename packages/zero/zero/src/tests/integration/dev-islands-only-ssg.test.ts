// Islands-only pages (#4371) under zero's DEV server in `mode: 'ssg'`.
//
// Production serves an islands-only page as server HTML whose islands alone
// hydrate. The dev server rendered pages only in `mode: 'ssr'`, so in an
// `ssg` app the page arrived as the bare app shell: `startClientLazy` found no
// islands-only marker and mounted the WHOLE app, and a handler outside an
// island ran in dev while it does nothing in production. Dev now server-renders
// the islands-only pages in every server-rendered mode (marker, loader output,
// no loader-data blob), so the client boots their islands and nothing else
// (`startIslandsOnlyPage`, locked in `client-islands-only.test.ts`); an app
// page keeps the shell, exactly as before.
import { resolve } from "node:path";
import pyreon from "@pyreon/vite-plugin";
import { createServer, type ViteDevServer } from "vite";
import { testCacheDir } from "../vite-test-cache";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zeroPlugin } from "../../vite-plugin";
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from "./dev-server-budget";

const FIXTURE_DIR = resolve(import.meta.dirname, "fixture-islands-only");
const MARKER = '<meta name="pyreon-hydrate" content="islands">';
let server: ViteDevServer;
let baseUrl: string;
const state = () => `baseUrl=${baseUrl} listening=${Boolean(server?.httpServer?.listening)}`;

beforeAll(async () => {
	server = await createServer({
		cacheDir: testCacheDir(),
		root: FIXTURE_DIR,
		configFile: false,
		plugins: [
			pyreon(),
			// `/about` has no `hydrate` export: the rule alone makes it islands-only.
			zeroPlugin({ mode: "ssg", routeRules: { "/about": { hydrate: "islands" } } }),
		],
		resolve: { conditions: ["bun"] },
		ssr: { resolve: { conditions: ["bun"] } },
		optimizeDeps: { noDiscovery: true, include: [] },
		server: { port: 0, watch: null },
		logLevel: "silent",
	});
	await server.listen();
	const address = server.httpServer?.address();
	if (address && typeof address === "object") baseUrl = `http://localhost:${address.port}`;
}, DEV_SERVER_BOOT_TIMEOUT_MS);

afterAll(async () => {
	await server?.close();
});

const page = async (path: string) =>
	(await devFetch(`${baseUrl}${path}`, `GET ${path}`, { observe: state })).text();

describe("islands-only pages under the dev server, mode 'ssg'", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
	it("an islands-only page is server-rendered and marked, so only its islands boot", async () => {
		const html = await page("/static");
		expect(html).toContain(MARKER);
		expect(html).toContain("STATIC_LOADER_TITLE");
		expect(html).toContain('<pyreon-island data-component="Counter"');
		// The link outside the island is server markup only: no loader data for
		// an app to hydrate it with.
		expect(html).toContain('data-testid="to-app"');
		expect(html).not.toContain("__PYREON_LOADER_DATA__");
	});

	it("a routeRules hydrate marks the page it matches", async () => {
		const html = await page("/about");
		expect(html).toContain('data-testid="about-page"');
		expect(html).toContain(MARKER);
	});

	it("an app page still gets the shell the client mounts the app into", async () => {
		const html = await page("/");
		expect(html).toContain("<!--pyreon-app-->");
		expect(html).not.toContain("APP_LOADER_TITLE");
		expect(html).not.toContain(MARKER);
	});
});
