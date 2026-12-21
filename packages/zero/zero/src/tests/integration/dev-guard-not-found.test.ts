/**
 * #5114 round 4: a guard's `notFound()` page under zero's DEV server (the
 * `renderSsr` router). As the production handler: the request's stores start
 * over at the denial (`guardNotFoundPages()`'s default `onDenial`), then the
 * page's whole chain runs again, so what the denying guard wrote never
 * reaches the page and what the page's own chain (the layout's guard) wrote
 * goes out with it.
 */
import { resolve } from "node:path";
import pyreon from "@pyreon/vite-plugin";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zeroPlugin } from "../../vite-plugin";
import { testCacheDir } from "../vite-test-cache";
import {
	DEV_SERVER_BOOT_TIMEOUT_MS,
	DEV_SERVER_TEST_TIMEOUT_MS,
	devFetch,
} from "./dev-server-budget";

const FIXTURE_DIR = resolve(import.meta.dirname, "fixture-dev-guard-not-found");

let server: ViteDevServer;
let baseUrl: string;

const state = () =>
	`baseUrl=${baseUrl} viteListening=${Boolean(server?.httpServer?.listening)}`;

beforeAll(async () => {
	server = await createServer({
		cacheDir: testCacheDir(),
		root: FIXTURE_DIR,
		configFile: false,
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

describe("dev: a guard's not-found page starts the request's stores over", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
	it("the denying guard's write is gone; the layout guard's (run again for the page) goes out", async () => {
		const res = await devFetch(`${baseUrl}/secret`, "a guard-denied page in dev", { observe: state });
		expect(res.status).toBe(404);
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		const html = await res.text();
		expect(html).toContain("Guard page not found");
		expect(html).not.toContain("SECRET-PAGE");
		expect(html).not.toContain("PROJECT-SECRET");
		expect(html).toContain("__PYREON_TRANSFER__");
		expect(html).toContain("LAYOUT-STATE");
	});
});
