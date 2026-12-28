// Dev must run the PRODUCTION request pipeline (createRequestPipeline):
// app middleware (the entry's own) → route middleware → framework endpoints
// (`/_pyreon/data`, `/_zero/actions/*`) → page. Pre-fix `vite dev` dispatched
// only fs API routes: the data endpoint and actions answered with the SPA
// shell / 404, route middleware never gated anything, and the entry's own
// middleware (security headers) existed only in production.
import { connect } from "node:net";
import { resolve } from "node:path";
import pyreon from "@pyreon/vite-plugin";
import { createServer, type ViteDevServer } from "vite";
import { testCacheDir } from "../vite-test-cache";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { actionId } from "../../actions-transform";
import { createSigner } from "../../utils/signed-cookie";
import { zeroPlugin } from "../../vite-plugin";
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from "./dev-server-budget";

const FIXTURE_DIR = resolve(import.meta.dirname, "fixture-dev-pipeline");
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
			zeroPlugin({ mode: "ssr" }),
			// A user plugin hosting its own dev backend, registered after Zero's (the typical order).
			{
				name: "user-dev-api",
				configureServer(s) {
					s.middlewares.use("/api/echo", (_req, res) => {
						res.statusCode = 201;
						res.end("echoed");
					});
				},
			},
		],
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

describe("zero dev runs the production request pipeline", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
	it("response hooks see every dev response: loggerMiddleware logs the real status (#4997)", async () => {
		const devLog = ((globalThis as Record<string, unknown>).__PYREON_TEST_DEV_LOG__ ??= []) as Array<{
			path: string;
			status: number;
		}>;
		devLog.length = 0;
		// Answered by the pipeline (route middleware), and by the dev SSR render.
		const denied = await devFetch(`${baseUrl}/secret`, "logged page, no auth", {
			observe: state,
			headers: { accept: "text/html" },
		});
		expect(denied.status).toBe(401);
		await denied.text();
		const page = await devFetch(`${baseUrl}/`, "logged page", { observe: state, headers: { accept: "text/html" } });
		expect(page.status).toBe(200);
		await page.text();
		// Any program of the machine can ask at this port, for example one that still looks for a server which had it before.
		const asked = () => devLog.filter(({ path }) => path === "/secret" || path === "/");
		for (let i = 0; i < 50 && asked().length < 2; i++) await new Promise((r) => setTimeout(r, 10));
		expect(asked()).toEqual([
			{ path: "/secret", status: 401 },
			{ path: "/", status: 200 },
		]);
	});

	it("an API route's own answer carries the entry middleware's CORS headers, its 500 included (#5179)", async () => {
		const ok = await devFetch(`${baseUrl}/api/cors`, "API route, cross-origin", {
			observe: state,
			headers: { origin: "https://app.example" },
		});
		expect(ok.status).toBe(200);
		expect([ok.headers.get("access-control-allow-origin"), ok.headers.get("vary")]).toEqual([
			"https://app.example",
			"Accept-Encoding, Origin",
		]);
		expect(await ok.json()).toEqual({ ok: true });
		const failed = await devFetch(`${baseUrl}/api/cors-boom`, "throwing API route, cross-origin", {
			observe: state,
			headers: { origin: "https://app.example" },
		});
		expect(failed.status).toBe(500);
		expect(failed.headers.get("access-control-allow-origin")).toBe("https://app.example");
		await failed.text();
	});

	it("every dev answer carries the production security headers, HSTS excepted", async () => {
		// The dev renderer's page, a 404 page, a gate's answer, an API route, a failure behind the overlay.
		const cases: [string, number][] = [["/", 200], ["/no-such-page", 404], ["/secret", 401], ["/api/cors", 200], ["/api/cors-boom", 500]];
		for (const [path, status] of cases) {
			const res = await devFetch(`${baseUrl}${path}`, `security headers of ${path}`, { observe: state, headers: { accept: "text/html" } });
			await res.text();
			expect([path, res.status]).toEqual([path, status]);
			expect([path, res.headers.get("x-frame-options"), res.headers.get("x-content-type-options")]).toEqual([path, "DENY", "nosniff"]);
			expect(res.headers.get("content-security-policy")).toBe(
				"object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
			);
			expect(res.headers.get("strict-transport-security")).toBeNull();
		}
	});

	it("route middleware gates the /_pyreon/data endpoint for its page", async () => {
		const denied = await devFetch(`${baseUrl}/_pyreon/data?path=/secret`, "data endpoint, no auth", {
			observe: state,
		});
		expect(denied.status).toBe(401);
		const ok = await devFetch(`${baseUrl}/_pyreon/data?path=/secret`, "data endpoint, authed", {
			observe: state,
			headers: { "x-auth": "ok" },
		});
		expect(ok.status).toBe(200);
		expect(JSON.stringify(await ok.json())).toContain("s3cret");
	});

	it("the entry's own middleware sets page headers and route middleware gates the page", async () => {
		const denied = await devFetch(`${baseUrl}/secret`, "page, no auth", {
			observe: state,
			headers: { accept: "text/html" },
		});
		expect(denied.status).toBe(401);
		const ok = await devFetch(`${baseUrl}/secret`, "page, authed", {
			observe: state,
			headers: { accept: "text/html", "x-auth": "ok" },
		});
		expect(ok.status).toBe(200);
		expect(ok.headers.get("x-entry-mw")).toBe("1");
		expect(await ok.text()).toContain("secret page");
	});

	it("a page that reads the request while it renders is per-visitor in dev as in production (#5135)", async () => {
		const res = await devFetch(`${baseUrl}/reads-request`, "page reading the request", {
			observe: state,
			headers: { accept: "text/html", "accept-language": "cs" },
		});
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("lang:cs");
		expect([res.headers.get("cache-control"), res.headers.get("x-pyreon-per-visitor")]).toEqual(["private", "locals"]);
	});

	it("a page whose locals carry visitor data is per-visitor in dev as in production (#5067)", async () => {
		const anon = await devFetch(`${baseUrl}/`, "anonymous page", { observe: state, headers: { accept: "text/html" } });
		expect(anon.status).toBe(200);
		await anon.text();
		expect([anon.headers.get("cache-control"), anon.headers.get("x-pyreon-per-visitor")]).toEqual(["public, s-maxage=60", null]);
		const mine = await devFetch(`${baseUrl}/`, "signed-in page", {
			observe: state,
			headers: { accept: "text/html", "x-user": "alice" },
		});
		expect(mine.status).toBe(200);
		await mine.text();
		expect([mine.headers.get("cache-control"), mine.headers.get("x-pyreon-per-visitor")]).toEqual(["private", "locals"]);
	});

	it("a page an <ErrorBoundary> showed its fallback in answers no-store in dev as in production (#5185)", async () => {
		const res = await devFetch(`${baseUrl}/degraded`, "page with a boundary fallback", {
			observe: state,
			headers: { accept: "text/html" },
		});
		expect(res.status).toBe(200);
		expect(await res.text()).toContain('<p id="fb">fallback</p>');
		expect([res.headers.get("cache-control"), res.headers.get("x-pyreon-per-visitor")]).toEqual(["no-store", null]);
		// A page with no failure keeps the entry middleware's caching.
		const fine = await devFetch(`${baseUrl}/`, "page with no failure", { observe: state, headers: { accept: "text/html" } });
		await fine.text();
		expect(fine.headers.get("cache-control")).toBe("public, s-maxage=60");
	});

	it("a route's error page answers 500 in dev, and a page with none still gets the error overlay (#5185)", async () => {
		const res = await devFetch(`${baseUrl}/route-error`, "page with a route error page", {
			observe: state,
			headers: { accept: "text/html" },
		});
		expect(res.status).toBe(500);
		const html = await res.text();
		expect(html).toContain('<p id="route-error">route error page: route page failed</p>');
		const crash = await devFetch(`${baseUrl}/crash`, "page with no error page", {
			observe: state,
			headers: { accept: "text/html" },
		});
		expect(crash.status).toBe(500);
		const overlay = await crash.text();
		expect(overlay).toContain("crash page failed");
		expect(overlay).not.toContain('id="route-error"');
	});

	it("middleware and the page render are one request: a handler middleware registered hears the page's errors (#5135)", async () => {
		const heard = ((globalThis as Record<string, unknown>).__PYREON_TEST_DEV_ERRORS__ ??= []) as string[];
		const res = await devFetch(`${baseUrl}/report`, "page reporting an error", {
			observe: state,
			headers: { accept: "text/html", "x-error-probe": "first" },
		});
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("reported");
		expect(heard).toContain("first:reported while the page rendered");
		// The handler ended with its request: the next request's page error is not its.
		const count = heard.length;
		const next = await devFetch(`${baseUrl}/report`, "page reporting an error, no probe", {
			observe: state,
			headers: { accept: "text/html" },
		});
		await next.text();
		expect(heard).toHaveLength(count);
	});

	it("a server action answers at /_zero/actions/* — after the entry middleware", async () => {
		// Actions register when their module evaluates; the home page imports it.
		await devFetch(`${baseUrl}/`, "home (registers the action)", {
			observe: state,
			headers: { accept: "text/html" },
		});
		const id = actionId("src/routes/index.ts", "echo");
		const res = await devFetch(`${baseUrl}/_zero/actions/${id}`, "action call", {
			observe: state,
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ msg: "hi" }),
		});
		expect(res.status).toBe(200);
		expect(JSON.stringify(await res.json())).toContain('"echoed":"hi"');
		const blocked = await devFetch(`${baseUrl}/_zero/actions/${id}`, "action call, gated", {
			observe: state,
			method: "POST",
			headers: { "content-type": "application/json", "x-block": "1" },
			body: JSON.stringify({ msg: "hi" }),
		});
		expect(blocked.status).toBe(403);
	});

	// The dev request URL was `new URL(req.url, "http://" + host)`: a
	// request-target of `//attacker.example/_zero/actions/<id>` (what a browser
	// sends for a form posting to `http://victim//attacker.example/...`) made
	// the URL's origin the attacker's — equal to their Origin header, so the
	// action's same-origin check passed. Raw socket: fetch would normalise it.
	it("a cross-origin action call cannot borrow its origin from the request-target", async () => {
		await devFetch(`${baseUrl}/`, "home (registers the action)", {
			observe: state,
			headers: { accept: "text/html" },
		});
		const id = actionId("src/routes/index.ts", "echo");
		const port = Number(new URL(baseUrl).port);
		const body = JSON.stringify({ msg: "hi" });
		const raw = (target: string) =>
			new Promise<string>((done, fail) => {
				const sock = connect(port, new URL(baseUrl).hostname, () =>
					sock.write(
						`POST ${target} HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: http://attacker.example\r\n` +
							`Content-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`,
					),
				);
				let out = "";
				sock.on("data", (d) => (out += String(d)));
				sock.on("end", () => done(out));
				sock.on("error", fail);
			});
		const plain = await raw(`/_zero/actions/${id}`);
		expect(plain.split("\r\n")[0]).toContain(" 403 ");
		for (const target of [
			`//attacker.example/_zero/actions/${id}`,
			`http://attacker.example/_zero/actions/${id}`,
		]) {
			const res = await raw(target);
			expect(res).not.toContain("echoed");
			expect(res.split("\r\n")[0]).not.toContain(" 200 ");
		}
	});

	// The dev server runs in this process: a failure nothing handled would also
	// fail this file as an unhandled error.
	const servesHome = async (after: string) => {
		const res = await devFetch(`${baseUrl}/`, `home after ${after}`, { observe: state, headers: { accept: "text/html" } });
		expect(res.status).toBe(200);
		await res.text();
	};

	it("a method no web Request can carry is answered with 501, as the runners answer it", async () => {
		await servesHome("the start");
		const port = Number(new URL(baseUrl).port);
		const trace = await new Promise<string>((done, fail) => {
			const sock = connect(port, new URL(baseUrl).hostname, () =>
				sock.write(`TRACE / HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: close\r\n\r\n`),
			);
			let out = "";
			sock.on("data", (d) => (out += String(d)));
			sock.on("end", () => done(out));
			sock.on("error", fail);
		});
		expect(trace.split("\r\n")[0]).toBe("HTTP/1.1 501 Not Implemented");
		expect(trace).toContain("X-Frame-Options: DENY\r\n");
		await servesHome("TRACE");
	});

	it("a response header that cannot be sent is that request's 500", async () => {
		const sendable = await devFetch(`${baseUrl}/api/answer?header=x`, "API answer", { observe: state });
		expect([sendable.status, await sendable.text()]).toEqual([200, "ok"]);
		const refused = await devFetch(`${baseUrl}/api/answer?header=a%01b`, "API answer with a refused header", { observe: state });
		expect(refused.status).toBe(500);
		await refused.text();
		await servesHome("a refused header");
	});

	it("a response whose body breaks is aborted, never completed", async () => {
		const broken = devFetch(`${baseUrl}/api/answer`, "API answer whose body breaks", { observe: state });
		await expect(broken.then((res) => res.text())).rejects.toThrow();
		await servesHome("a broken body");
	});

	it("a loader redirect carries a Location that names the target, as production's does", async () => {
		const res = await devFetch(`${baseUrl}/moved?to=${encodeURIComponent("/a\u0001b \u017e")}`, "loader redirect", {
			observe: state,
			redirect: "manual",
			headers: { accept: "text/html" },
		});
		expect([res.status, res.headers.get("location")]).toEqual([307, "/a%01b%20%C5%BE"]);
	});

	// An action is gated as the page that DECLARES it — on its own endpoint
	// and when posted to another page through ?_action=.
	it("an action declared on a guarded page runs only after that page's middleware", async () => {
		const id = actionId("src/routes/secret.ts", "reveal");
		const call = (headers: Record<string, string>) =>
			devFetch(`${baseUrl}/_zero/actions/${id}`, "gated action call", {
				observe: state,
				method: "POST",
				headers: { "content-type": "application/json", ...headers },
				body: "{}",
			});
		const denied = await call({});
		expect(denied.status).toBe(401);
		expect(await denied.text()).not.toContain("SECRET-ACTION-RAN");
		const ok = await call({ "x-auth": "ok" });
		expect(ok.status).toBe(200);
		expect(await ok.text()).toContain("SECRET-ACTION-RAN");
		const viaPublicPage = await devFetch(`${baseUrl}/?_action=${id}`, "gated action via a public page", {
			observe: state,
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded", "x-zero-action": "1" },
			body: "a=1",
		});
		expect(viaPublicPage.status).toBe(401);
		expect(await viaPublicPage.text()).not.toContain("SECRET-ACTION-RAN");
	});

	it("an action no page declares is refused, not run ungated", async () => {
		const res = await devFetch(`${baseUrl}/_zero/actions/${actionId("src/actions.ts", "shared")}`, "shared action", {
			observe: state,
			method: "POST",
			headers: { "content-type": "application/json", "x-auth": "ok" },
			body: "{}",
		});
		expect(res.status).toBe(403);
		expect(await res.text()).not.toContain("SHARED-RAN");
	});

	it("a not-found page under a guarded folder runs the folder middleware", async () => {
		for (const url of [`${baseUrl}/vault/nope`, `${baseUrl}/_pyreon/data?path=/vault/nope`]) {
			const denied = await devFetch(url, "guarded not-found, no auth", { observe: state, headers: { accept: "text/html" } });
			expect(denied.status).toBe(401);
			const ok = await devFetch(url, "guarded not-found, authed", {
				observe: state,
				headers: { accept: "text/html", "x-auth": "ok" },
			});
			expect(ok.status).not.toBe(401);
		}
	});

	it("a non-GET request to a page answers 405/204 like production, not the SPA shell", async () => {
		const post = await devFetch(`${baseUrl}/`, "POST to a page", {
			observe: state,
			method: "POST",
			headers: { accept: "text/html" },
		});
		expect(post.status).toBe(405);
		expect(post.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
		const options = await devFetch(`${baseUrl}/`, "OPTIONS to a page", { observe: state, method: "OPTIONS" });
		// Vite's own CORS middleware answers a bare OPTIONS (204, no `Allow`)
		// before any plugin middleware — same status as production.
		expect(options.status).toBe(204);
	});

	it("a non-GET to an /api path no route claims reaches the user's own dev middleware, not a 405", async () => {
		const res = await devFetch(`${baseUrl}/api/echo`, "POST to a user-plugin /api endpoint", {
			observe: state,
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{}",
		});
		expect(res.status).toBe(201);
		expect(await res.text()).toBe("echoed");
	});

	// #5173: the loader's `request` is not the Request the pipeline's
	// middleware keyed the session by (dev builds its own for the page render,
	// the data endpoint one for the page URL). Both must find the session, and
	// the loader's session write must reach the visitor.
	const SESSION_SECRET = "dev-pipeline-fixture-session-secret-0123456789";
	const sessionCookie = async (data: Record<string, unknown>) =>
		`pyreon_session=${await createSigner([SESSION_SECRET], "pyreon-session").sign(data, 3600)}`;
	const sessionSent = async (res: Response) => {
		const set = res.headers.getSetCookie().filter((c) => c.startsWith("pyreon_session="));
		expect(set).toHaveLength(1);
		return createSigner([SESSION_SECRET], "pyreon-session").verify(set[0]!.slice("pyreon_session=".length).split(";")[0]!);
	};

	it("a page load's loader reads the session by its request, and its write goes out (#5173)", async () => {
		const res = await devFetch(`${baseUrl}/visitor`, "page reading the session", {
			observe: state,
			headers: { accept: "text/html", cookie: await sessionCookie({ userId: "u1" }) },
		});
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("user:u1");
		expect(await sessionSent(res)).toEqual({ userId: "u1", visits: 1 });
	});

	it.each<[string, string, RequestInit]>([
		["an API route that reads it", "/api/whoami", {}],
		["an API route that writes it", "/api/whoami", { method: "POST" }],
		["an API route that got another Request", "/api/whoami", { headers: { "x-replace": "1" } }],
		["a page whose loader uses it", "/visitor", { headers: { accept: "text/html" } }],
		["a loader that redirects", "/visitor?then-redirect", { headers: { accept: "text/html" } }],
	])("an answer that used the session is for its visitor only: %s", async (_, path, init) => {
		const res = await devFetch(baseUrl + path, "answer that used the session", {
			observe: state,
			redirect: "manual",
			...init,
			headers: { origin: baseUrl, cookie: await sessionCookie({ userId: "u1" }), ...init.headers },
		});
		expect([res.headers.get("cache-control"), res.headers.get("vary")]).toEqual(["private, no-store", expect.stringMatching(/\bCookie\b/)]);
	});

	it("a refused page is not stored, in dev as in production, when a middleware read the session and a later one made the page public", async () => {
		const headers = { accept: "text/html", "x-auth": "ok", "x-read-session": "1" };
		const dev = await devFetch(`${baseUrl}/vault/refused`, "refused page after a session read", { observe: state, headers });
		const { default: production } = (await server.ssrLoadModule("/src/entry-server.ts")) as { default: (req: Request) => Promise<Response> };
		const built = await production(new Request(`${baseUrl}/vault/refused`, { headers }));
		for (const res of [dev, built]) {
			expect([res.status, res.headers.get("cache-control")]).toEqual([404, "private, no-store"]);
			expect(await res.text()).toContain("vault-404");
		}
	});

	it("each answer is for its visitor only when the app runs the session through a queue", async () => {
		const ask = async () => {
			const res = await devFetch(`${baseUrl}/api/whoami`, "session read in a queue", { observe: state, headers: { "x-queue": "1" } });

			return res.headers.get("cache-control");
		};
		expect(await Promise.all([ask(), ask()])).toEqual(["private, no-store", "private, no-store"]);
	});

	it("a sign-in action called from the client sends its session, with the middleware's headers (#5176)", async () => {
		await devFetch(`${baseUrl}/`, "home (registers the action)", { observe: state, headers: { accept: "text/html" } });
		const id = actionId("src/routes/index.ts", "signIn");
		const res = await devFetch(`${baseUrl}/_zero/actions/${id}`, "sign-in action call", {
			observe: state,
			method: "POST",
			headers: { "content-type": "application/json", accept: "application/json", "x-zero-action": "1" },
			body: "{}",
		});
		expect(res.status).toBe(200);
		expect(await sessionSent(res)).toEqual({ userId: "u2" });
		expect(res.headers.get("x-entry-mw")).toBe("1");
		expect(res.headers.get("cache-control")).toBe("private, no-store");
	});

	it("a middleware's own answer carries the session an earlier middleware rotated (#5176)", async () => {
		const id = actionId("src/routes/index.ts", "echo");
		const res = await devFetch(`${baseUrl}/_zero/actions/${id}`, "gated action call after a rotation", {
			observe: state,
			method: "POST",
			headers: { "content-type": "application/json", "x-block": "1", "x-rotate": "1", cookie: await sessionCookie({ userId: "u1" }) },
			body: "{}",
		});
		expect(res.status).toBe(403);
		expect(await sessionSent(res)).toEqual({ userId: "u1", rotated: 1 });
	});

	it("a loader that writes the session and redirects sends the session (#5176)", async () => {
		const res = await devFetch(`${baseUrl}/visitor?then-redirect`, "page loader redirect after a write", {
			observe: state,
			redirect: "manual",
			headers: { accept: "text/html", cookie: await sessionCookie({ userId: "u1" }) },
		});
		expect([301, 302, 303, 307, 308]).toContain(res.status);
		expect(await sessionSent(res)).toEqual({ userId: "u1", visits: 1 });
	});

	it("a data request's loader reads the session by its request, and its write goes out (#5173)", async () => {
		const res = await devFetch(`${baseUrl}/_pyreon/data?path=/visitor`, "data request reading the session", {
			observe: state,
			headers: { cookie: await sessionCookie({ userId: "u1" }) },
		});
		expect(res.status).toBe(200);
		expect(JSON.stringify(await res.json())).toContain('"user":"u1"');
		expect(await sessionSent(res)).toEqual({ userId: "u1", visits: 1 });
	});

	it("a middleware that returns no answer refuses the request in dev as in production", async () => {
		const logged = vi.spyOn(server.config.logger, "error");
		// Vite logs its own failures here too.
		const lines = () => logged.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("[Pyreon]"));
		const get = async (returns: string) => {
			const res = await devFetch(`${baseUrl}/answers?visitor-query`, `page whose middleware returns ${returns}`, {
				observe: state,
				headers: { accept: "text/html", "x-returns": returns },
			});

			return [res.status, (await res.text()).includes("the answers page")];
		};
		try {
			expect(await get("nothing")).toEqual([200, true]);
			expect(lines()).toEqual([]);
			const refused = {
				user: "an object",
				false: "false",
				path: "a string",
				redirect: "an object",
				package: "a Response that is not the global one",
			};
			for (const [returns, type] of Object.entries(refused)) {
				logged.mockClear();
				expect([returns, ...(await get(returns))]).toEqual([returns, 500, false]);
				expect(lines()).toEqual([expect.stringContaining(`[Pyreon] Middleware "middleware" of route "/answers" returned ${type}, `)]);
				expect(lines()[0]).not.toContain("visitor-query");
			}
		} finally {
			logged.mockRestore();
		}
	});
});
