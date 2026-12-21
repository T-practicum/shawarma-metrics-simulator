import { test } from "node:test";
import assert from "node:assert/strict";
import { initial, simulate } from "./engine.mjs";
import { valid, defaults, rate } from "./settings.mjs";
const config = {
  ...defaults,
  profile: "flat",
  write: true,
  clients: 1,
  orders: 1,
  rps: 30,
  wait: 1,
  cook: 2,
  give: 1,
  cancel: 0,
  errors: 0,
};
const env = {
  PLACE_ID: "3",
  ITEM_ID: "2",
  BASE_URL: "https://mock.invalid",
  COOK_USER: "cook",
  MANAGER_USER: "manager",
  COOK_PASSWORD: "fixture",
  MANAGER_PASSWORD: "fixture",
};
test("rates and bounds", () => {
  assert.equal(defaults.rps, 6);
  assert(valid(config));
  assert(!valid({ ...config, rps: 31 }));
  for (let t = 0; t < 300; t++)
    assert(rate({ ...config, profile: "wave" }, t) <= 30);
});
test("fail closed when guard unavailable", async () => {
  const state = initial();
  let calls = 0;
  await simulate(
    state,
    config,
    env,
    async () => {
      throw Error("denied");
    },
    async () => calls++,
  );
  assert.equal(calls, 0);
  assert.equal(state.phase, "error");
});
test("GET only without writes", async () => {
  const s = initial();
  await simulate(
    s,
    { ...config, write: false },
    env,
    () => assert.fail(),
    async (url, opt) => {
      assert.equal(opt.method, "GET");
      s.stop = true;
      return Response.json([]);
    },
  );
  assert.equal(s.requests, 1);
});
test("real order flow against fixture and cleanup", async () => {
  const s = initial(),
    events = [];
  const timeout = setTimeout(() => (s.stop = true), 12000);
  try {
    await simulate(
      s,
      config,
      env,
      async (action) => events.push(action),
      async (url, opt) => {
        const body = JSON.parse(opt.body || "{}");
        const path = new URL(url).pathname;
        if (path.endsWith("/places/3"))
          return Response.json({ id: 3, name: "[SIM] Test", status: "OPEN" });
        if (path.endsWith("/menu"))
          return Response.json([{ id: 2, is_available: true }]);
        if (path.endsWith("/login"))
          return Response.json({ access_token: body.username || "user" });
        if (path.endsWith("/me"))
          return Response.json({
            place_id: 3,
            role: opt.headers.Authorization.split(" ")[1].toUpperCase(),
          });
        if (path.endsWith("/register")) {
          assert.match(body.name, /^SIM-[a-f0-9]{32}$/);
          events.push("register");
        }
        if (path === "/api/v1/orders") {
          events.push("order");
          return Response.json({ order_id: 12, place_id: 3 });
        }
        if (path.endsWith("/status")) {
          events.push(body.status);
          if (body.status === "COMPLETED") s.stop = true;
        }
        return Response.json([]);
      },
    );
    assert.deepEqual(events, [
      "check",
      "save",
      "register",
      "order",
      "COOKING",
      "READY",
      "COMPLETED",
      "clean",
    ]);
    assert.equal(s.done, 1);
  } finally {
    clearTimeout(timeout);
  }
});
test("failed registration still triggers cleanup", async () => {
  const actions = [],
    s = initial();
  await simulate(
    s,
    { ...config, managers: 0 },
    env,
    async (a) => actions.push(a),
    async (url) => {
      if (url.endsWith("/places/3"))
        return Response.json({ id: 3, name: "[SIM] Demo", status: "OPEN" });
      if (url.endsWith("/menu"))
        return Response.json([{ id: 2, is_available: true }]);
      if (url.endsWith("/login"))
        return Response.json({ access_token: "cook" });
      if (url.endsWith("/me"))
        return Response.json({ place_id: 3, role: "COOK" });
      if (url.endsWith("/register")) return new Response(null, { status: 409 });
      return Response.json([]);
    },
  );
  assert.deepEqual(actions, ["check", "save", "clean"]);
  assert.equal(s.phase, "error");
});

import { parseRun, duration } from "./settings.mjs";
import { incidents } from "./incidents.mjs";
test("catalog and duration", () => {
  assert.equal(new Set(incidents.map(([id]) => id)).size, 23);
  for (const [, , , action] of incidents)
    if (typeof action === "object") assert(valid({ ...config, ...action }));
  assert.equal(duration({ ...config, minutes: 120, seconds: 7 }), 7207);
  assert(!valid({ ...config, minutes: 0, seconds: 0 }));
  assert(!valid({ ...config, seconds: 60 }));
  assert(!valid({ ...config, write: false, streams: 0 }));
});
test("private credentials are separated from public configuration", () => {
  const person = { login: "+70001234567", password: "secret123" };
  const input = {
    ...config,
    accounts: { clients: [person] },
    extra: "secret123",
  };
  assert(!JSON.stringify(parseRun(input).config).includes("secret123"));
  assert.throws(() =>
    parseRun({ ...input, accounts: { clients: [person], readers: [person] } }),
  );
  assert.throws(() =>
    parseRun({
      ...input,
      accounts: { clients: [{ ...person, login: "+79991234567" }] },
    }),
  );
  assert.deepEqual(parseRun({ ...input, write: false }).accounts.clients, []);
});
test("background alone stops after one second", async () => {
  const s = initial();
  await simulate(
    s,
    { ...config, write: false, minutes: 0, seconds: 1, streams: 1 },
    env,
    () => assert.fail(),
    async () => Response.json([]),
  );
  assert.equal(s.elapsed, 1);
  assert(s.background > 0);
  assert.equal(s.requests, s.background);
});
test("named roles, technical cancellation, refresh and logout without background", async () => {
  const s = initial(),
    events = [];
  const row = (login) => ({ login, password: "somefixture" });
  const accounts = {
    clients: [row("+70000000001")],
    readers: [row("+70000000002")],
    cooks: [row("chef")],
    managers: [row("boss")],
  };
  await simulate(
    s,
    {
      ...config,
      streams: 0,
      minutes: 0,
      seconds: 6,
      cancel: 100,
      reason: "TECHNICAL_FAILURE",
    },
    env,
    async () => {},
    async (url, opt) => {
      const path = new URL(url).pathname,
        body = JSON.parse(opt.body || "{}");
      if (path.endsWith("/places/3"))
        return Response.json({ id: 3, name: "[SIM] Test", status: "OPEN" });
      if (path.endsWith("/menu"))
        return Response.json([{ id: 2, is_available: true }]);
      if (path.endsWith("/login"))
        return Response.json(
          { access_token: body.username || body.phone, expires_in: 61 },
          { headers: { "set-cookie": "sid=" + (body.username || body.phone) } },
        );
      if (path.endsWith("/me"))
        return Response.json({
          place_id: 3,
          role:
            opt.headers.Authorization === "Bearer chef" ? "COOK" : "MANAGER",
        });
      if (path.endsWith("/refresh")) {
        events.push(opt.headers.Cookie);
        return Response.json(
          { access_token: "new" },
          { headers: { "set-cookie": "sid=rotated" } },
        );
      }
      if (path.endsWith("/logout")) events.push("logout " + opt.headers.Cookie);
      if (path.endsWith("/register")) events.push(body.phone);
      if (path.endsWith("/cart") || path.endsWith("/kitchen/orders"))
        events.push(opt.headers.Authorization);
      if (path === "/api/v1/orders")
        return Response.json({ order_id: 12, place_id: 3 });
      if (path.endsWith("/status")) {
        events.push(body.cancellation_reason);
        s.stop = true;
      }
      return Response.json([]);
    },
    accounts,
  );
  assert.equal(s.phase, "finished");
  assert.equal(s.background, undefined);
  for (const value of [
    "sid=chef",
    "Bearer boss",
    "Bearer +70000000002",
    "+70000000001",
    "TECHNICAL_FAILURE",
    "logout sid=rotated",
  ])
    assert(events.includes(value), value);
});
