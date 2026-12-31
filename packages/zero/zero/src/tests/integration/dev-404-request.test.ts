/**
 * The not-found page of `zero dev` gets the request, as every page rendered on
 * the server does: its layout's loader reads a header, the page has the
 * middleware's `locals` and the query, and a loader's redirect is the answer.
 */
import { resolve } from "node:path";
import pyreon from "@pyreon/vite-plugin";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { zeroPlugin } from "../../vite-plugin";
import { testCacheDir } from "../vite-test-cache";
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from "./dev-server-budget";

describe.each(["ssr", "isr", "ssg"] as const)("dev 404 and its request, mode %s", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, (mode) => {
	let server: ViteDevServer;
	let baseUrl: string;

	const ask = (path: string, headers: Record<string, string>): Promise<Response> =>
		devFetch(`${baseUrl}${path}`, `not-found page in ${mode}`, {
			headers: { accept: "text/html", ...headers },
			redirect: "manual",
			observe: () => `baseUrl=${baseUrl}`,
		});

	beforeAll(async () => {
		server = await createServer({
			cacheDir: testCacheDir(),
			root: resolve(import.meta.dirname, "fixture-not-found-request"),
			configFile: false,
			plugins: [pyreon(), zeroPlugin({ mode })],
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

	it("the loader of its layout reads a header, and the page has the locals and the query", async () => {
		const res = await ask("/no-such-page?from=mail", { "accept-language": "cs", "x-user": "ada" });
		const html = await res.text();
		expect(res.status).toBe(404);
		for (const text of ["language:cs", "user:ada", "not here, from:mail"]) expect(html).toContain(text);
		expect(res.headers.get("x-pyreon-per-visitor")).toBe("locals");
	});

	it("a redirect of that loader is the answer", async () => {
		const res = await ask("/no-such-page", { "x-signed-out": "1" });
		await res.text();
		expect([res.status, res.headers.get("location")]).toEqual([307, "/login"]);
	});
});
