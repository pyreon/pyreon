/**
 * #5114 round 5: a guard's `notFound()` page under zero's DEV server (the
 * `renderSsr` router). As the production handler, the denied navigation is
 * one run: the page renders and sends the request's state as it stands at
 * the denial, the layout guard's write and the denier's alike.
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

describe("dev: a guard's not-found page is one run, in the state at the denial", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
	it("the layout guard's write and the denying guard's go out with the page", async () => {
		const res = await devFetch(`${baseUrl}/secret`, "a guard-denied page in dev", { observe: state });
		expect(res.status).toBe(404);
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		const html = await res.text();
		expect(html).toContain("Guard page not found");
		expect(html).not.toContain("SECRET-PAGE");
		expect(html).toContain("PROJECT-SECRET");
		expect(html).toContain("__PYREON_TRANSFER__");
		expect(html).toContain("LAYOUT-STATE");
	});
});
