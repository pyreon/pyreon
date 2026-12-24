import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { portalPageSpecs } from "./portal-page.shared";
import { productionTruthSpecs } from "./production-truth.shared";

/**
 * SSR node-deploy artifact gate (Bug A + C). Runs against the emitted
 * `node dist/index.js` server — see `e2e-configs/ssr-node.config.ts`.
 *
 * Bug A: the adapter staged the client with `cp(clientOutDir, outDir/client)`
 * where `clientOutDir === outDir === dist` — a copy-into-self EINVAL that
 * aborted staging, so `dist/index.js` (the runnable server) never existed.
 * Bug C: even when it ran, the server static-served the SSR template
 * `index.html` at `/`, shipping the unfilled `<!--pyreon-app-->` shell
 * instead of server-rendering the home route.
 *
 * If the server didn't boot, every spec here fails at the webServer step.
 */
test.describe("SSR node deploy artifact", () => {
  // #5176 review: the generated node server copied response headers into an
  // object one entry at a time, so only the LAST Set-Cookie went out.
  for (const [label, path] of [["a rendered page", "/"], ["a middleware's own answer", "/?answer"]] as const) {
    test(`${label} sends every Set-Cookie (two cookies on one answer)`, async ({ request }) => {
      const res = await request.get(path, { headers: { "x-two-cookies": "1" }, maxRedirects: 0 });
      const cookies = res.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie").map((h) => h.value.split(";")[0]);
      expect(cookies).toEqual(["probe_session=s1", "probe_locale=en"]);
    });
  }

  test("GET / is SERVER-RENDERED, not the empty template shell", async ({
    page,
  }) => {
    // Raw server response — no browser rendering/hydration.
    const resp = await page.request.get("/");
    expect(resp.status()).toBe(200);
    const html = await resp.text();
    // Server-rendered route content is present in the RAW response.
    expect(html).toContain("data-pyreon-router-view");
    expect(html).toContain('data-testid="nav-home"');
    // The PAGE's own content — NOT just the layout chrome. The layout's nav
    // (`nav-home`) renders even when the page leaf is empty, so it could not
    // catch the 0.30.0 empty-page regression: the lazy page component wasn't
    // resolved before the synchronous render, so the depth-1 RouterView
    // rendered NOTHING inside the layout (status 200, masked by hydration).
    // Asserting the route's OWN content is the gap-closer.
    expect(html).toContain("Interactive Counter");
    // The unfilled SSR template placeholder must NEVER reach the client.
    expect(html).not.toContain("<!--pyreon-app-->");
  });

  test("GET /about is server-rendered (PAGE content, not just the layout nav)", async ({
    page,
  }) => {
    const resp = await page.request.get("/about");
    expect(resp.status()).toBe(200);
    const html = await resp.text();
    expect(html).toContain('data-testid="nav-about"');
    // The about PAGE's own marker — empty pre-fix (lazy component unresolved),
    // present after the handler resolves lazy components via `preloadRoute`.
    expect(html).toContain('data-testid="about-page"');
    expect(html).not.toContain("<!--pyreon-app-->");
  });

  test("GET /posts is server-rendered FROM ITS LOADER (page content + data + hydration payload)", async ({
    page,
  }) => {
    // The real-app surface: a route with a `loader` + `useLoaderData`. Proves
    // the production server runs the loader server-side, renders the data
    // (not an empty shell), and emits the hydration payload so the client can
    // hydrate the loaded data — not just that static routes render.
    const resp = await page.request.get("/posts");
    expect(resp.status()).toBe(200);
    const html = await resp.text();
    expect(html).toContain("data-pyreon-router-view");
    // The posts PAGE's own marker — the gap-closer (layout nav alone passed
    // even when the page rendered blank pre-fix).
    expect(html).toContain('data-testid="posts-page"');
    expect(html).not.toContain("<!--pyreon-app-->");
    // Loader data serialized for client hydration.
    expect(html).toContain("__PYREON_LOADER_DATA__");
  });

  test("dynamic [id] route + API route are served", async ({ page }) => {
    // Dynamic-route loader (/posts/1) renders ...
    const dyn = await page.request.get("/posts/1");
    expect(dyn.status()).toBe(200);
    expect(await dyn.text()).not.toContain("<!--pyreon-app-->");
    // ... and API routes are dispatched by the production server (not 404ed).
    const api = await page.request.get("/api/posts");
    expect(api.status()).toBe(200);
    expect(api.headers()["content-type"]).toContain("json");
    const body = await api.json();
    expect(Array.isArray(body) && body.length > 0).toBe(true);
  });

  test("static client assets are served", async ({ page }) => {
    const html = await (await page.request.get("/")).text();
    const match = html.match(/\/assets\/[\w.-]+\.js/);
    expect(
      match,
      "expected a hashed /assets/*.js reference in the SSR HTML",
    ).toBeTruthy();
    const asset = await page.request.get(match![0]);
    expect(asset.status()).toBe(200);
    expect(asset.headers()["content-type"]).toContain("javascript");
  });

  test("every kind of answer carries the default security headers", async ({ request }) => {
    const html = await (await request.get("/")).text();
    const asset = html.match(/\/assets\/[\w.-]+\.js/)?.[0] ?? "no asset in the page";
    const paths = {
      page: "/",
      prerendered: "/hybrid-static",
      "SPA shell": "/hybrid-spa",
      asset,
      "API route": "/api/posts",
      "loader data": "/_pyreon/data?path=/posts",
      "404 page": "/no-such-page",
      "refused fragment": "/_pyreon/fragment/NotRegistered",
    };
    for (const [kind, path] of Object.entries(paths)) {
      const headers = (await request.get(path, { maxRedirects: 0 })).headers();
      expect(
        {
          kind,
          nosniff: headers["x-content-type-options"],
          frame: headers["x-frame-options"],
          csp: headers["content-security-policy"],
          opener: headers["cross-origin-opener-policy"],
          referrer: headers["referrer-policy"],
          permissions: headers["permissions-policy"],
          // http, and a local host: never pinned.
          hsts: headers["strict-transport-security"],
        },
      ).toEqual({
        kind,
        nosniff: "nosniff",
        frame: "DENY",
        csp: "object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
        opener: undefined,
        referrer: "strict-origin-when-cross-origin",
        permissions: "camera=(self), microphone=(self), geolocation=(self)",
        hsts: undefined,
      });
    }
  });

  test("a sign-in popup that returns to a page of the app still has its opener", async ({ page, context, baseURL }) => {
    // The provider is another origin. It sends the popup back to the app's own page.
    const provider = createServer((req, res) => {
      const back = new URL(req.url ?? "/", "http://provider.example").searchParams.get("back");
      res.setHeader("content-type", "text/html");
      res.end(`<!doctype html><title>provider</title><script>location.href = ${JSON.stringify(back)}</script>`);
    });
    await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
    try {
      await page.goto("/");
      const heard = page.evaluate(
        () => new Promise((resolve) => addEventListener("message", (e) => e.data === "signed in" && resolve(e.data))),
      );
      const authorize = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/authorize?back=${encodeURIComponent(`${baseURL}/posts?code=1`)}`;
      const [popup] = await Promise.all([
        context.waitForEvent("page"),
        page.evaluate((url) => void window.open(url, "_blank", "width=400,height=400"), authorize),
      ]);
      await popup.waitForURL("**/posts?code=1");
      expect(await popup.evaluate(() => window.opener !== null)).toBe(true);
      await popup.evaluate(() => window.opener.postMessage("signed in", location.origin));
      expect(await heard).toBe("signed in");
    } finally {
      provider.close();
    }
  });

  test("compresses pages, and sends the precompressed sibling of an asset", async ({ request }) => {
    const get = async (path: string, encoding: string) => {
      const res = await request.get(path, { headers: { "accept-encoding": encoding } });
      return { coding: res.headers()["content-encoding"], vary: res.headers()["vary"] ?? "", text: await res.text() };
    };
    const page = await get("/posts", "br");
    const plain = await get("/posts", "identity");
    expect([page.coding, plain.coding]).toEqual(["br", undefined]);
    expect(page.vary).toContain("Accept-Encoding");
    expect(page.text).toContain('data-testid="posts-page"');
    const asset = plain.text.match(/\/assets\/[\w.-]+\.js/)![0];
    const packed = await get(asset, "br");
    const raw = await get(asset, "identity");
    expect([packed.coding, raw.coding]).toEqual(["br", undefined]);
    expect(packed.text).toBe(raw.text);
  });

  // ─── Phase 2 — hybrid rendering (per-route renderMode in an SSR app) ───────

  test("hybrid 'ssg' route is served STATIC-FIRST — identical build-time stamp across requests", async ({
    page,
  }) => {
    // hybrid-static.ts declares `renderMode = 'ssg'` and its loader bakes a
    // timestamp AT RENDER TIME. Static-first proof: two requests return the
    // SAME stamp (rendered once, at build). An SSR render would produce a
    // fresh stamp per request — so this assertion is the load-bearing
    // discriminator, not just a 200 check.
    const first = await (await page.request.get("/hybrid-static")).text();
    const second = await (await page.request.get("/hybrid-static")).text();
    const stampOf = (html: string) =>
      html.match(/data-testid="hybrid-static-stamp">(?:<!--\$-->)?(\d+)/)?.[1];
    const a = stampOf(first);
    const b = stampOf(second);
    expect(a, "expected the build-time stamp in the response").toBeTruthy();
    expect(a).toBe(b);
  });

  test("hybrid 'spa' route returns the CSR SHELL raw — and mounts client-side", async ({
    page,
  }) => {
    // hybrid-spa.ts declares `renderMode = 'spa'` — the opt-out-of-SSR hatch.
    // RAW response: no server-rendered page markup, no unfilled placeholders.
    const raw = await (await page.request.get("/hybrid-spa")).text();
    expect(raw).not.toContain("hybrid-spa-page");
    expect(raw).not.toContain("<!--pyreon-app-->");
    // The shell still carries the hashed client entry — that's what mounts.
    expect(raw).toMatch(/\/assets\/[\w.-]+\.js/);

    // Browser: the client takes the SPA cold-start path (mount + loaders)
    // and the page becomes interactive.
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto("/hybrid-spa");
    await expect(page.getByTestId("hybrid-spa-page")).toBeVisible();
    await page.getByTestId("hybrid-spa-inc").click();
    await expect(page.getByTestId("hybrid-spa-count")).toHaveText("1");
    expect(errors, errors.join("\n")).toHaveLength(0);
  });

  // ─── Phase 4 — server islands (cacheable page, per-request holes) ──────────

  test("server island: the PAGE carries only the marker; fragments render PER REQUEST", async ({
    page,
  }) => {
    // 1. Raw page response: the marker (with fallback) is present, the
    //    island's CONTENT is not — that's what keeps the page cacheable.
    const raw = await (await page.request.get("/server-island-demo")).text();
    expect(raw).toContain("<pyreon-server-island");
    expect(raw).toContain('data-name="ServerStamp"');
    expect(raw).toContain("server-stamp-fallback");
    expect(raw).not.toContain('data-testid="server-stamp"');

    // 2. The fragment endpoint renders per request: two fetches → two
    //    DIFFERENT stamps (the inverse of hybrid-static's static-first
    //    proof, where two fetches must be IDENTICAL). The page signed the
    //    marker (`data-page` + `data-sig`); the fragment request sends them
    //    back, and an unsigned request is refused.
    const attr = (n: string) =>
      (new RegExp(`${n}="([^"]*)"`).exec(raw)?.[1] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    expect(attr("data-sig")).toMatch(/^\d+\./);
    const propsQ =
      `?props=${encodeURIComponent(attr("data-props"))}` +
      `&page=${encodeURIComponent(attr("data-page"))}&sig=${encodeURIComponent(attr("data-sig"))}`;
    const unsigned = await page.request.get(
      `/_pyreon/fragment/ServerStamp?props=${encodeURIComponent(JSON.stringify({ label: "now" }))}`,
    );
    expect(unsigned.status()).toBe(403);
    const f1 = await (
      await page.request.get(`/_pyreon/fragment/ServerStamp${propsQ}`)
    ).text();
    await new Promise((r) => setTimeout(r, 5));
    const f2 = await (
      await page.request.get(`/_pyreon/fragment/ServerStamp${propsQ}`)
    ).text();
    expect(f1).toContain("now:");
    expect(f2).toContain("now:");
    expect(f1).not.toBe(f2);

    // 3. Unknown or unsigned island names are refused before any lookup.
    const nope = await page.request.get("/_pyreon/fragment/NotRegistered");
    expect(nope.status()).toBe(403);

    // 4. In the browser, the client activation swaps the fragment in.
    await page.goto("/server-island-demo");
    await expect(page.getByTestId("server-stamp")).toBeVisible();
    await expect(page.getByTestId("server-stamp")).toContainText("now:");
  });

  // ─── Phase 5 — server loaders (.server.ts siblings + single-fetch) ─────────

  test("server loader: SSR runs it in-process (cookies flow); the client bundle excludes it", async ({
    page,
  }) => {
    // SSR render: the .server.ts sibling ran with the real request.
    const resp = await page.request.get("/secret-data", {
      headers: { Cookie: "probe=1" },
    });
    const html = await resp.text();
    expect(html).toContain("SERVER_ONLY_SENTINEL_q7x9");
    // Reactive/loader values are wrapped in `<!--$-->` hydration range markers.
    expect(html).toMatch(/cookie-flag">(?:<!--\$-->)?yes/);
    // The hydration blob carries the data (no client refetch on first load).
    expect(html).toContain("__PYREON_LOADER_DATA__");
  });

  test("server loader: client-side navigation single-fetches /_pyreon/data (no reload)", async ({
    page,
  }) => {
    const dataRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/_pyreon/data")) dataRequests.push(r.url());
    });
    await page.goto("/");
    await page.evaluate(() => {
      (window as never as Record<string, unknown>).__nav_sentinel = "alive";
    });
    // Navigate client-side through a REAL Link (the router's own nav
    // pipeline — guards, loaders, the /_pyreon/data single-fetch).
    await page.getByTestId("nav-secret").click();
    await expect(page.getByTestId("secret-value")).toHaveText(
      "SERVER_ONLY_SENTINEL_q7x9",
      { timeout: 10_000 },
    );
    // Exactly one single-fetch request served the whole chain.
    expect(dataRequests.length).toBe(1);
    expect(dataRequests[0]).toContain("path=%2Fsecret-data");
    // No full reload happened (the window sentinel survived).
    const sentinel = await page.evaluate(
      () => (window as never as Record<string, unknown>).__nav_sentinel,
    );
    expect(sentinel).toBe("alive");
  });

  test("a loader notFound() answers 404 with _404 in the layout, and hydrates onto the SAME nodes", async ({
    page,
  }) => {
    // `/posts/:id` matches; its loader throws notFound() for an unknown id.
    const resp = await page.request.get("/posts/9999");
    expect(resp.status()).toBe(404);
    const html = await resp.text();
    expect(html).toContain('data-testid="not-found-page"');
    expect(html).toContain('data-testid="nav-home"'); // inside the layout
    expect(html).toContain('"__pyreonNotFound":true'); // hydration marker

    // Hydration must resolve the same not-found chain the server rendered:
    // capture the server's node before the (deferred) client entry runs,
    // then check the hydrated page still shows THAT node.
    await page.addInitScript(() => {
      document.addEventListener("readystatechange", () => {
        if (document.readyState === "interactive") {
          (window as never as Record<string, unknown>).__serverNotFound =
            document.querySelector('[data-testid="not-found-page"]');
        }
      });
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" || /mismatch/i.test(m.text())) errors.push(m.text());
    });
    await page.goto("/posts/9999");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("not-found-page")).toBeVisible();
    await expect(page.getByTestId("post-page")).toHaveCount(0);
    const sameNode = await page.evaluate(
      () =>
        (window as never as Record<string, unknown>).__serverNotFound != null &&
        document.querySelector('[data-testid="not-found-page"]') ===
          (window as never as Record<string, unknown>).__serverNotFound,
    );
    expect(sameNode, "the hydrated page must adopt the server's not-found node").toBe(true);
    // 404 responses log nothing to the console (the 404 document request
    // itself is reported by Chromium as a failed resource load).
    expect(errors.filter((e) => !/status of 404/.test(e))).toEqual([]);
  });

  test("hydrates + client-side navigation works (assets load + run)", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto("/");
    await expect(page.getByTestId("nav-home")).toBeVisible();
    // A working in-app navigation proves the client bundle loaded + hydrated
    // (which in turn proves static assets were served by the node server).
    await page.getByTestId("nav-about").click();
    await expect(page).toHaveURL(/\/about$/);
    expect(errors, errors.join("\n")).toHaveLength(0);
  });
  // Route middleware is the documented auth hook. It must gate EVERY way to
  // the page and its server data — not only a bare full-page GET.
  test("route middleware gates the page, a query-string variant, and the data endpoint", async ({
    page,
  }) => {
    for (const path of [
      "/guarded",
      "/guarded?x=1",
      "/_pyreon/data?path=/guarded",
      `/_pyreon/data?path=${encodeURIComponent("/guarded?x=1")}`,
    ]) {
      const res = await page.request.get(path);
      expect(res.status(), path).toBe(401);
      expect(await res.text(), path).not.toContain("GUARDED_SENTINEL_m4k2");
    }
    const ok = await page.request.get("/_pyreon/data?path=/guarded", {
      headers: { "x-demo-auth": "let-me-in" },
    });
    expect(ok.status()).toBe(200);
    expect(await ok.text()).toContain("GUARDED_SENTINEL_m4k2");
  });

  // #5084: a gate on a CLIENT navigation. The click fetches
  // `/_pyreon/data?path=<page>`; the gate answers that request, and a real
  // browser `fetch` FOLLOWS a raw 302 (the router used to get the target's
  // HTML and fail with a JSON parse error). Real fetch, real document load.
  test("a redirecting _layout gate on a client navigation is a client redirect with next= the page", async ({
    page,
  }) => {
    const dataRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/_pyreon/data")) dataRequests.push(r.url());
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/gate-nav-probe");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => {
      (window as never as Record<string, unknown>).__nav_sentinel = "alive";
    });
    await page.getByTestId("nav-members").click();
    await expect(page).toHaveURL(/\/about\?next=/, { timeout: 10_000 });
    const url = new URL(page.url());
    expect(url.pathname).toBe("/about");
    expect(url.searchParams.get("next")).toBe("/members?tab=1");
    expect(page.url()).not.toContain("_pyreon");
    // A client navigation: no reload, ONE data request, nothing followed.
    expect(await page.evaluate(() => (window as never as Record<string, unknown>).__nav_sentinel)).toBe("alive");
    expect(dataRequests).toHaveLength(1);
    expect(await page.getByTestId("members-secret").count()).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
    // The cookie set in front of the gate reached the browser through the envelope.
    expect((await page.context().cookies()).some((c) => c.name === "members_gate")).toBe(true);
  });

  test("a page with its own gate works, and no script the browser gets has a gate in it", async ({ page }) => {
    const errors: string[] = [];
    const scripts: Promise<string>[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.request().resourceType() === "script") scripts.push(r.text());
    });
    const refused = await page.request.get("/account", { maxRedirects: 0 });
    expect(refused.status()).toBe(302);
    expect(refused.headers().location).toBe("/about?next=%2Faccount");
    expect((await page.request.post("/api/session")).status()).toBe(204);
    await page.goto("/account");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("account-user")).toHaveText("ada");
    await page.getByTestId("account-ask").click();
    await expect(page.getByTestId("account-seen")).toHaveText("server only");
    const code = (await Promise.all(scripts)).join("\n");
    // The page's own text is in them, the options of `requireUser({ redirectTo })` are not.
    expect(code).toContain("account-seen");
    expect(code).not.toContain("redirectTo");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("the data request of a redirecting gate answers the JSON envelope; a full page load the real 302", async ({
    page,
  }) => {
    const data = await page.request.get(`/_pyreon/data?path=${encodeURIComponent("/members?tab=1")}`, { maxRedirects: 0 });
    expect(data.status()).toBe(200);
    expect(data.headers()["cache-control"]).toBe("private, no-store");
    expect(await data.json()).toEqual({ redirect: { to: "/about?next=%2Fmembers%3Ftab%3D1", status: 302 } });
    const full = await page.request.get("/members?tab=1", { maxRedirects: 0 });
    expect(full.status()).toBe(302);
    expect(full.headers().location).toBe("/about?next=%2Fmembers%3Ftab%3D1");
    const head = await page.request.head(`/_pyreon/data?path=${encodeURIComponent("/members")}`, { maxRedirects: 0 });
    expect(head.status()).toBe(200);
  });

  test("a 401 gate on a client navigation loads the page as a document (the gate's answer, not the error boundary)", async ({
    page,
  }) => {
    await page.goto("/gate-nav-probe");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => {
      (window as never as Record<string, unknown>).__nav_sentinel = "alive";
    });
    const documentLoad = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/guarded" && r.request().resourceType() === "document",
    );
    await page.getByTestId("nav-guarded").click();
    const res = await documentLoad;
    expect(res.status()).toBe(401);
    await expect(page).toHaveURL(/\/guarded$/);
    await expect(page.locator("body")).toHaveText("Unauthorized");
    // A document load: the previous page's window is gone.
    expect(await page.evaluate(() => (window as never as Record<string, unknown>).__nav_sentinel)).toBeUndefined();
  });

  // A server action is gated as the page that DECLARES it — on its own
  // endpoint and when posted to a public page through `?_action=`. Before the
  // fix both paths ran `/guarded`'s action without `/guarded`'s middleware.
  test("an action declared on a guarded page runs only for a requester that page admits", async ({
    page,
  }) => {
    const auth = { "x-demo-auth": "let-me-in" };
    const html = await (await page.request.get("/guarded", { headers: auth })).text();
    const id = /data-action="([^"]+)"/.exec(html)?.[1];
    expect(id, "the guarded page exposes its action id").toBeTruthy();
    const endpoint = `/_zero/actions/${id}`;
    const viaPublic = `/?_action=${id}`;
    const form = { "content-type": "application/x-www-form-urlencoded", "x-zero-action": "1" };
    for (const res of [
      await page.request.post(endpoint, { data: {} }),
      await page.request.post(viaPublic, { headers: form, data: "a=1" }),
    ]) {
      expect(res.status()).toBe(401);
      expect(await res.text()).not.toContain("GUARDED_ACTION_SENTINEL_q7v1");
    }
    const ok = await page.request.post(endpoint, { headers: auth, data: {} });
    expect(ok.status()).toBe(200);
    expect(await ok.text()).toContain("GUARDED_ACTION_SENTINEL_q7v1");
  });

  // A URL under a guarded folder that matches no page renders the folder's
  // not-found page INSIDE its layout, so the layout's loader runs. Before the
  // fix the layout's middleware (which lists page patterns only) did not.
  test("a not-found page under a guarded folder runs the folder middleware first", async ({
    page,
  }) => {
    for (const path of ["/vault/nope", "/_pyreon/data?path=/vault/nope"]) {
      const denied = await page.request.get(path);
      expect(denied.status(), path).toBe(401);
      expect(await denied.text(), path).not.toContain("VAULT_LAYOUT_SENTINEL_p3x9");
    }
    const ok = await page.request.get("/vault/nope", { headers: { "x-demo-auth": "let-me-in" } });
    expect(ok.status()).toBe(404);
    const html = await ok.text();
    expect(html).toContain('data-testid="vault-not-found"');
    expect(html).toContain("VAULT_LAYOUT_SENTINEL_p3x9");
  });

  // The node runner used to drop request bodies, so every API POST arrived
  // empty and `req.json()` threw.
  test("an API POST reaches its handler with its body", async ({ page }) => {
    const res = await page.request.post("/api/posts", {
      data: { title: "from e2e", body: "body survives" },
    });
    expect(res.status()).toBe(201);
    expect(await res.json()).toMatchObject({
      title: "from e2e",
      body: "body survives",
    });
  });
});

/**
 * @pyreon/zero `<Link>` prefetch — the modulepreload MIME bug.
 *
 * `doPrefetch` used to inject `<link rel="modulepreload" href={routePath}>`.
 * The href is the ROUTE PATH, which this SSR server returns as `text/html`, so
 * the browser fetched it as a module script and logged strict-MIME "Failed to
 * load module script" on EVERY hovered link. The fix warms the real chunk via
 * `router.preloadComponents(...)`. The `rel="prefetch" as="document"` hint is
 * gone too: it was a credentialed GET of the page, so the server ran the
 * route's middleware, guards and loaders for a page the visitor may never
 * open. A hover now requests no page from the server at all. This runs
 * against the real built SSR server (route paths return HTML),
 * so it observes the ACTUAL browser console error — happy-dom can't.
 *
 * Bisect-verified: a `<Link>` that injects that modulepreload fails
 * this spec with a captured "Failed to load module script" error + a
 * `link[rel="modulepreload"][href="/about"]` present in <head>.
 */
test.describe("zero <Link> prefetch — no modulepreload MIME error", () => {
  test("hovering a <Link> warms the route without a broken modulepreload", async ({
    page,
  }) => {
    const moduleErrors: string[] = [];
    page.on("console", (m) => {
      if (
        m.type() === "error" &&
        /Failed to load module script/i.test(m.text())
      ) {
        moduleErrors.push(m.text());
      }
    });
    // Some browsers surface the strict-MIME failure as a page error too.
    page.on("pageerror", (e) => {
      if (/Failed to load module script/i.test(e.message))
        moduleErrors.push(e.message);
    });

    await page.goto("/link-prefetch-probe");
    // Every request for the hovered page's document (a prefetch of it would
    // make the server run its middleware, guards and loaders).
    const pageRequests: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/about") pageRequests.push(r.url());
    });
    const link = page.locator(
      '[data-testid="link-prefetch-probe"] a[href="/about"]',
    );
    await expect(link).toBeVisible();

    await link.hover();
    // Let the prefetch inject its hints and (in the broken version) let the
    // module fetch resolve to the failing MIME check.
    await page.waitForTimeout(600);

    // 1. No strict-MIME console error from a modulepreload against an HTML route.
    expect(moduleErrors, moduleErrors.join("\n")).toHaveLength(0);
    // 2. No modulepreload hint pointing at the route path (the bug's DOM mutation).
    await expect(
      page.locator('head link[rel="modulepreload"][href="/about"]'),
    ).toHaveCount(0);
    // 3. No document prefetch, and no request for the page: the hover warms
    // code only, never the server's render of a page nobody opened.
    await expect(page.locator('head link[rel="prefetch"]')).toHaveCount(0);
    expect(pageRequests).toEqual([]);
  });
});

/**
 * Server functions — `examples/fixtures/ssr-showcase/src/routes/form-actions.tsx`: a
 * route `action` export submitted through `<Form>`. The same form must work
 * with JavaScript DISABLED (real POST → server runs the action → re-render or
 * 303) and enhanced WITH JavaScript (fetch, no navigation, loaders revalidate).
 * Names are unique per spec: the guestbook lives in the server process.
 */
test.describe("server functions (<Form> + route action)", () => {
  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("a form post runs the action and re-renders with the result", async ({
      page,
    }) => {
      await page.goto("/form-actions");
      await page.getByTestId("name-input").fill("nojs-ann");
      await page.getByTestId("submit").click();
      await expect(page.getByTestId("result")).toHaveText("added: nojs-ann");
      await expect(page.getByTestId("entries")).toContainText("nojs-ann");
      // A plain document POST landed on the page itself.
      expect(new URL(page.url()).pathname).toBe("/form-actions");
    });

    test("a fail() re-renders with the error and its status", async ({
      page,
    }) => {
      await page.goto("/form-actions");
      const [resp] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === "POST"),
        page.getByTestId("submit").click(),
      ]);
      expect(resp.status()).toBe(422);
      await expect(page.getByTestId("result")).toHaveText(
        "error: Name is required",
      );
    });

    test("a redirect() is POST/Redirect/GET (303)", async ({ page }) => {
      await page.goto("/form-actions");
      await page.getByTestId("name-input").fill("nojs-leaver");
      await page.getByTestId("submit-redirect").click();
      await expect(page).toHaveURL(/\/about$/);
      const list = await page.request.get("/form-actions");
      expect(await list.text()).toContain("nojs-leaver");
    });
  });

  /**
   * `defineAction(schema, handler)` — `examples/fixtures/ssr-showcase/src/routes/form-actions-validated.tsx`.
   * The Standard Schema runs on the server before the handler: an invalid
   * form answers 422 with per-field messages, a valid one reaches the handler
   * with the parsed (coerced) output — with and without JavaScript.
   */
  test.describe("validated action input (defineAction(schema, handler))", () => {
    test.describe("without JavaScript", () => {
      test.use({ javaScriptEnabled: false });

      test("an invalid form answers 422 with per-field messages; a valid one reaches the handler", async ({
        page,
      }) => {
        await page.goto("/form-actions-validated");
        await page.getByTestId("email-input").fill("not-an-email");
        await page.getByTestId("age-input").fill("9");
        const [resp] = await Promise.all([
          page.waitForResponse((r) => r.request().method() === "POST"),
          page.getByTestId("signup").click(),
        ]);
        expect(resp.status()).toBe(422);
        await expect(page.getByTestId("email-error")).toHaveText("Enter an email address");
        await expect(page.getByTestId("age-error")).toHaveText("Must be 13 or older");
        await expect(page.getByTestId("welcome")).toHaveText("none");

        await page.getByTestId("email-input").fill("ada@example.com");
        await page.getByTestId("age-input").fill("36");
        await page.getByTestId("signup").click();
        await expect(page.getByTestId("welcome")).toHaveText("ada@example.com (37 next year)");
      });
    });

    test("with JavaScript: field errors render without a navigation", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/form-actions-validated");
      await page.waitForLoadState("networkidle");
      await page.getByTestId("email-input").fill("nope");
      await page.getByTestId("age-input").fill("20");
      await page.getByTestId("signup").click();
      await expect(page.getByTestId("email-error")).toHaveText("Enter an email address");
      await expect(page.getByTestId("age-error")).toHaveText("");
      await page.getByTestId("email-input").fill("grace@example.com");
      await page.getByTestId("signup").click();
      await expect(page.getByTestId("welcome")).toHaveText("grace@example.com (21 next year)");
      expect(errors).toEqual([]);
    });
  });

  /**
   * Echo after a failed post — `examples/fixtures/ssr-showcase/src/routes/form-echo.tsx`.
   * Without JavaScript the re-rendered page brings back what was typed in the
   * fields bound through formEcho (input, textarea, select) and never the password —
   * neither in the field nor anywhere in the HTML; the answer is private and
   * uncached. With JavaScript the typed values simply stay.
   */
  test.describe("echo after a failed post (formEcho)", () => {
    test.describe("without JavaScript", () => {
      test.use({ javaScriptEnabled: false });

      test("typed values come back, the password never does", async ({ page }) => {
        await page.goto("/form-echo");
        await page.getByTestId("email").fill("not-an-email");
        await page.getByTestId("bio").fill('Hi <b>there</b> "quoted"');
        await page.getByTestId("plan").selectOption("pro");
        await page.getByTestId("password").fill("hunter2-e2e-secret");
        await page.getByTestId("tajne").fill("unguessable-e2e-secret");
        const [resp] = await Promise.all([
          page.waitForResponse((r) => r.request().method() === "POST"),
          page.getByTestId("send").click(),
        ]);
        expect(resp.status()).toBe(422);
        expect(resp.headers()["cache-control"]).toBe("private, no-store");
        const html = await resp.text();
        expect(html).not.toContain("hunter2-e2e-secret");
        expect(html).not.toContain("unguessable-e2e-secret");
        await expect(page.getByTestId("email-error")).toHaveText("Enter an email address");
        await expect(page.getByTestId("email")).toHaveValue("not-an-email");
        await expect(page.getByTestId("bio")).toHaveValue('Hi <b>there</b> "quoted"');
        await expect(page.getByTestId("plan")).toHaveValue("pro");
        await expect(page.getByTestId("password")).toHaveValue("");
        await expect(page.getByTestId("tajne")).toHaveValue("");

        // Fix only the email; the bio and plan are still there.
        await page.getByTestId("email").fill("ada@example.com");
        await page.getByTestId("password").fill("long-enough-pw");
        await page.getByTestId("send").click();
        await expect(page.getByTestId("welcome")).toHaveText("ada@example.com");
      });
    });

    test("with JavaScript: the typed values stay and the page hydrates cleanly", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/form-echo");
      await page.waitForLoadState("networkidle");
      await page.getByTestId("email").fill("nope");
      await page.getByTestId("password").fill("short");
      await page.getByTestId("send").click();
      await expect(page.getByTestId("email-error")).toHaveText("Enter an email address");
      await expect(page.getByTestId("email")).toHaveValue("nope");
      await expect(page.getByTestId("password")).toHaveValue("short");
      expect(errors).toEqual([]);
    });

    test("a no-JS failure page hydrates with the echoed values (no mismatch)", async ({ browser }) => {
      // Post without JavaScript, then load the same answer with JavaScript on:
      // the hydrated fields keep the values the server rendered.
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/form-echo");
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => {
        const form = document.querySelector('[data-testid="echo-form"]') as HTMLFormElement;
        // Submit natively (bypasses the enhanced handler): the full no-JS round trip.
        (form.querySelector('[data-testid="email"]') as HTMLInputElement).value = "bad-email";
        (document.querySelector('[data-testid="nick"]') as HTMLInputElement).value = "ada-outside";
        (document.querySelector('[data-testid="tajne"]') as HTMLInputElement).value = "unguessable-e2e-secret";
        HTMLFormElement.prototype.submit.call(form);
      });
      await page.waitForURL(/_action=/);
      await page.waitForLoadState("networkidle");
      await expect(page.getByTestId("email-error")).toHaveText("Enter an email address");
      await expect(page.getByTestId("email")).toHaveValue("bad-email");
      // Rendered after the form (form="…"): its value is in the result too.
      await expect(page.getByTestId("nick")).toHaveValue("ada-outside");
      // Not in the hydrated field, and nowhere in the document.
      await expect(page.getByTestId("tajne")).toHaveValue("");
      expect(await page.content()).not.toContain("unguessable-e2e-secret");
      expect(errors).toEqual([]);
      await ctx.close();
    });
  });

  test("a cross-origin form post is rejected before the handler runs", async ({
    request,
  }) => {
    const resp = await request.post("/form-actions", {
      form: { name: "forged-entry" },
      headers: { origin: "https://evil.example" },
    });
    expect(resp.status()).toBe(403);
    expect(await (await request.get("/form-actions")).text()).not.toContain(
      "forged-entry",
    );
  });

  test("with JavaScript: submits via fetch, no navigation, loaders revalidate", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/form-actions");
    await page.waitForLoadState("networkidle");
    // A full document navigation would wipe this marker.
    await page.evaluate(() => {
      (window as unknown as { __noReload: boolean }).__noReload = true;
    });
    const documentPosts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.resourceType() === "document")
        documentPosts.push(r.url());
    });
    await page.getByTestId("name-input").fill("js-bea");
    await page.getByTestId("submit").click();
    await expect(page.getByTestId("result")).toHaveText("added: js-bea");
    // router.revalidate() re-fetched the server loader.
    await expect(page.getByTestId("entries")).toContainText("js-bea");
    expect(
      await page.evaluate(
        () => (window as unknown as { __noReload?: boolean }).__noReload,
      ),
    ).toBe(true);
    expect(documentPosts).toEqual([]);
    // resetOnSuccess cleared the field.
    await expect(page.getByTestId("name-input")).toHaveValue("");
    expect(errors).toEqual([]);
  });

  // `examples/fixtures/ssr-showcase/src/routes/action-invalidate.tsx`
  test("ctx.invalidate: the query an action names is fetched again, another one is not", async ({
    page,
  }) => {
    const fetched: string[] = [];
    page.on("request", (r) => {
      const { pathname } = new URL(r.url());
      if (pathname.startsWith("/api/")) fetched.push(pathname);
    });
    const times = (path: string) => fetched.filter((p) => p === path).length;
    await page.goto("/action-invalidate");
    // Both lists come from the browser's own fetches, so the page is hydrated here.
    await expect(page.getByTestId("notes")).toContainText("notes:");
    await expect(page.getByTestId("posts")).toContainText("posts:");
    expect([times("/api/notes"), times("/api/posts")]).toEqual([1, 1]);
    const note = `note-${Date.now()}`;
    await page.getByTestId("note-input").fill(note);
    await page.getByTestId("add-note").click();
    await expect(page.getByTestId("notes")).toContainText(note);
    await page.waitForLoadState("networkidle");
    expect([times("/api/notes"), times("/api/posts")]).toEqual([2, 1]);
  });

  test("a document POST re-render hydrates with the result kept (then enhances)", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" || /mismatch/i.test(m.text()))
        errors.push(m.text());
    });
    await page.goto("/form-actions?tab=guests");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("name-input").fill("hydrate-cy");
    // form.submit() skips the submit event → a real document POST, exactly
    // what a browser does before (or without) the enhancement.
    await Promise.all([
      page.waitForNavigation(),
      page.evaluate(() => {
        const f = document.querySelector(
          '[data-testid="guestbook-form"]',
        ) as HTMLFormElement;
        HTMLFormElement.prototype.submit.call(f);
      }),
    ]);
    await page.waitForLoadState("networkidle");
    // The page query survived the post.
    expect(new URL(page.url()).search).toContain("tab=guests");
    // Server-rendered result survives hydration (read back from the page's state).
    await expect(page.getByTestId("result")).toHaveText("added: hydrate-cy");
    // And the hydrated form is live: an enhanced submission updates in place.
    await page.getByTestId("name-input").fill("hydrate-dee");
    await page.getByTestId("submit").click();
    await expect(page.getByTestId("result")).toHaveText("added: hydrate-dee");
    expect(errors).toEqual([]);
  });

  test("with JavaScript: a redirect() navigates client-side", async ({
    page,
  }) => {
    await page.goto("/form-actions");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("name-input").fill("js-leaver");
    await page.getByTestId("submit-redirect").click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByTestId("about-page")).toBeVisible();
  });
});

test.describe("layouts and index pages at one path, each with a loader", () => {
  for (const [start, next] of [
    ["panel", "deep"],
    ["deep", "panel"],
  ] as const) {
    test(`each shows its own data: load ${start}, click ${next}, go back`, async ({
      page,
    }) => {
      const url = { panel: "/same-path", deep: "/same-path/deep" };
      const expectOwn = async (name: "panel" | "deep") => {
        await expect(page).toHaveURL(new RegExp(`${url[name]}$`));
        await expect(page.getByTestId(`${name}-layout`)).toHaveText(`${name} layout`);
        await expect(page.getByTestId(`${name}-index`)).toHaveText(`${name} index`);
      };
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      await page.goto(url[start]);
      // Hydrated: the data now on screen is what the browser read.
      await page.waitForLoadState("networkidle");
      await expectOwn(start);
      await page.getByTestId(`to-${next}`).click();
      await expectOwn(next);
      await page.goBack();
      await expectOwn(start);
      await page.getByTestId(`to-${next}`).click();
      await expectOwn(next);
      expect(errors).toEqual([]);
    });
  }
});

test.describe("production truth (A1)", () => {
  productionTruthSpecs();
  portalPageSpecs("/portal-probe");
});
