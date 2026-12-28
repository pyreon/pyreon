// `redirect()` under `vite dev` for an app with a base: the answer leads to the path with the base, as in production
// (`packages/core/server/src/tests/redirect-base.test.ts`).
import { resolve } from "node:path";
import pyreon from "@pyreon/vite-plugin";
import { createServer, type ViteDevServer } from "vite";
import { testCacheDir } from "../vite-test-cache";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zeroPlugin } from "../../vite-plugin";
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from "./dev-server-budget";

let server: ViteDevServer;
let baseUrl: string;
const state = () => `baseUrl=${baseUrl} listening=${Boolean(server?.httpServer?.listening)}`;

beforeAll(async () => {
	server = await createServer({
		cacheDir: testCacheDir(),
		root: resolve(import.meta.dirname, "fixture-dev-form-actions"),
		configFile: false,
		plugins: [pyreon(), zeroPlugin({ mode: "ssr", base: "/app/" })],
		resolve: { conditions: ["bun"] },
		ssr: { resolve: { conditions: ["bun"] } },
		optimizeDeps: { noDiscovery: true, include: [] },
		server: { port: 0 },
		logLevel: "silent",
	});
	await server.listen();
	const address = server.httpServer?.address();
	if (address && typeof address === "object") baseUrl = `http://localhost:${address.port}`;
}, DEV_SERVER_BOOT_TIMEOUT_MS);

afterAll(async () => {
	await server?.close();
});

describe("zero dev redirects under a base", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
	it("a page", async () => {
		const res = await devFetch(`${baseUrl}/app/moved`, "page that redirects", {
			observe: state,
			redirect: "manual",
			headers: { accept: "text/html" },
		});
		expect([res.status, res.headers.get("location")]).toEqual([307, "/app/guest"]);
	});

	it("a page that renders again after a form post without JavaScript", async () => {
		const res = await devFetch(`${baseUrl}/app/moved`, "form post that redirects", {
			observe: state,
			method: "POST",
			redirect: "manual",
			headers: { "content-type": "application/x-www-form-urlencoded", accept: "text/html", origin: baseUrl },
			body: "name=",
		});
		expect([res.status, res.headers.get("location")]).toEqual([303, "/app/guest"]);
	});
});
