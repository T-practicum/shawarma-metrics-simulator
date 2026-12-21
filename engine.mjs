import { randomUUID, randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { rate, duration } from "./settings.mjs";
export function initial() {
  return {
    phase: "idle",
    requests: 0,
    errors: 0,
    expected: 0,
    orders: 0,
    done: 0,
    cancelled: 0,
    clients: 0,
    elapsed: 0,
    p95: 0,
    history: [],
    message: "",
  };
}
export async function simulate(
  s,
  c,
  env,
  guard,
  request = fetch,
  accounts = {},
) {
  const place = Number(env.PLACE_ID),
    item = Number(env.ITEM_ID),
    base = env.BASE_URL;
  const finished = new Set(),
    times = [],
    queue = [],
    workers = [],
    sessions = [];
  let issued = 0,
    serving = 0,
    registered = false,
    consecutive = 0,
    ended = false,
    clock = 0,
    next = 0,
    inflight = 0,
    last = 0;
  const real = c.write;
  const run = randomUUID().replaceAll("-", "");
  const stop = new Error("end");
  const delay = async (sec) => {
    const target = clock + sec * 1000;
    do {
      if (ended || s.stop) throw stop;
      await sleep(50);
    } while (clock < target || s.paused);
  };
  async function http(
    path,
    {
      token,
      body,
      method = body ? "POST" : "GET",
      expected,
      key,
      logout,
      session,
      cookie,
    } = {},
  ) {
    if (!logout) {
      const turn = issued++;
      while (
        !ended &&
        !s.stop &&
        (turn !== serving ||
          s.paused ||
          performance.now() < next ||
          inflight >= c.parallel)
      )
        await sleep(
          turn === serving
            ? Math.max(2, Math.min(50, next - performance.now()))
            : 10,
        );
      if (s.stop || ended) throw stop;
      serving++;
      next = performance.now() + 1000 / rate(c, clock / 1000);
    }
    inflight++;
    const started = performance.now();
    const headers = {
      "X-Auth-Request": "1",
      "User-Agent": "shawarma-simulator",
    };
    if (token) headers.Authorization = "Bearer " + token.access_token;
    if (key) headers["Idempotency-Key"] = key;
    if (body) headers["Content-Type"] = "application/json";
    if (logout || cookie) headers.Cookie = logout || cookie;
    try {
      const res = await request(base + path, {
        method,
        headers,
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      });
      const text = await res.text();
      if (expected && res.status === expected) {
        s.expected++;
        consecutive = 0;
        return;
      }
      if (!res.ok || expected)
        throw Error(method + " " + path + " · HTTP " + res.status);
      if (session) {
        const cookie = res.headers.get("set-cookie")?.split(";")[0];
        if (cookie) session.cookie = cookie;
      }
      const result =
        text && res.headers.get("content-type")?.includes("json")
          ? decode(text)
          : null;
      consecutive = 0;
      return result;
    } catch (e) {
      s.errors++;
      if (++consecutive >= 3 || !expected) throw e;
    } finally {
      inflight--;
      s.requests++;
      if (times.length >= 500) times.shift();
      times.push(performance.now() - started);
    }
  }

  function decode(text) {
    try {
      return JSON.parse(text);
    } catch {
      throw Error("Некорректный JSON от API");
    }
  }
  async function authenticate(session, body) {
    const data = await http(
      "/api/v1" + session.path + (body ? "/login" : "/refresh"),
      { method: "POST", body, session, cookie: session.cookie },
    );
    if (!data?.access_token) throw Error("Не получен токен сессии");
    session.access_token = data.access_token;
    session.refreshAt =
      Date.now() + Math.max(1, (data.expires_in || 900) - 60) * 1000;
    return session;
  }
  function login(path, body) {
    const session = { path };
    sessions.push(session);
    return authenticate(session, body);
  }
  async function api(path, opts) {
    const session = opts?.token;
    if (session && Date.now() >= session.refreshAt) {
      if (!session.cookie) throw Error("Нет cookie для продления сессии");
      session.refreshing ??= authenticate(session).finally(() => {
        session.refreshing = null;
      });
      await session.refreshing;
    }
    return http("/api/v1" + path, opts);
  }

  const launch = (fn) =>
    workers.push(
      fn().catch((e) => {
        if (e !== stop) {
          s.message = e.message;
          ended = true;
        }
      }),
    );
  async function staff(role, account) {
    const username = account?.login ?? env[role + "_USER"],
      password = account?.password ?? env[role + "_PASSWORD"];
    if (!username || !password)
      throw Error("Укажите логин и пароль для " + role);
    const token = await login("/business/auth", { username, password });
    const me = await api("/business/auth/me", { token });
    if (me.place_id !== place || me.role !== role)
      throw Error("Проверьте роль и точку сотрудника");
    return token;
  }
  async function customer(account) {
    const phone =
        account?.login ??
        "+7000" + String(randomInt(10000000)).padStart(7, "0"),
      password = account?.password ?? randomUUID();
    await api("/auth/register", {
      body: { phone, password, name: "SIM-" + run },
    });
    s.clients++;
    const token = await login("/auth", { phone, password });
    let previous;
    for (let i = 0; i < c.orders; i++) {
      if (i) {
        await delay(c.interval);
        while (!finished.has(previous)) await delay(0.25);
      }
      await api("/places/" + place + "/menu", { token });
      await api("/cart/items", {
        token,
        body: { menu_item_id: item, quantity: 1, selected_modifiers: [] },
      });
      const order = await api("/orders", {
        token,
        key: randomUUID(),
        body: { order_type: "PICKUP" },
      });
      if (order.place_id !== place || !Number.isSafeInteger(order.order_id))
        throw Error("Неожиданный ответ оформления");
      previous = order.order_id;
      queue.push(previous);
      s.orders++;
      await api("/orders/active", { token });
    }
  }
  async function kitchen(token) {
    while (!ended) {
      if (!queue.length) {
        await delay(0.25);
        continue;
      }
      const id = queue.shift();
      const patch = (status, extra) =>
        api("/kitchen/orders/" + id + "/status", {
          method: "PATCH",
          token,
          body: { status, ...extra },
        });
      await delay(c.wait);
      if (Math.random() * 100 < c.cancel) {
        await patch("CANCELLED", { cancellation_reason: c.reason });
        finished.add(id);
        s.cancelled++;
        continue;
      }
      await patch("COOKING");
      await delay(c.cook);
      await patch("READY");
      await delay(c.give);
      await patch("COMPLETED");
      finished.add(id);
      s.done++;
    }
  }
  async function manager(token) {
    while (!ended) {
      await api("/kitchen/orders?place_id=" + place, { token });
      await delay(c.poll);
    }
  }
  async function reader({ login: phone, password }) {
    const token = await login("/auth", { phone, password });
    while (!ended) {
      await api("/places/" + place + "/menu", { token });
      await api("/cart", { token });
      await api("/orders/active", { token });
      await delay(c.poll);
    }
  }
  async function browse() {
    while (!ended) {
      const x = Math.random() * 100;
      if (x < c.errors / 2) await api("/cart", { expected: 401 });
      else if (x < c.errors)
        await api("/business/places/9223372036854775807", { expected: 404 });
      else if (place && Math.random() * 100 < c.menuShare)
        await api("/places/" + place + "/menu");
      else if (Math.random() < 1 / 3) await http("/");
      else await api("/business/places");
      s.background = (s.background || 0) + 1;
      if (c.gap) await delay(c.gap);
    }
  }
  let prev = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    if (!s.paused) clock += now - prev;
    prev = now;
    if (Math.floor(clock / 1000) > s.elapsed) {
      s.elapsed = Math.floor(clock / 1000);
      if (s.history.length >= 1800) s.history.shift();
      s.history.push(s.requests - last);
      last = s.requests;
      const sorted = times.slice(-500).sort((a, b) => a - b);
      s.p95 = Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1] || 0);
    }
    if (clock >= duration(c) * 1000 || s.stop) ended = true;
  }, 50);
  try {
    if (real) {
      if (
        !Number.isSafeInteger(place) ||
        place <= 0 ||
        !Number.isSafeInteger(item) ||
        item <= 0
      )
        throw Error("Укажите ID точки и блюда");
      await guard("check", run);
      const p = await api("/business/places/" + place);
      if (p.id !== place || !p.name.startsWith("[SIM] ") || p.status !== "OPEN")
        throw Error("Нужна открытая точка [SIM]");
      const menu = await api("/places/" + place + "/menu");
      if (!menu.some((m) => m.id === item && m.is_available))
        throw Error("Блюдо недоступно на тестовой точке");
      async function team(role, rows) {
        const tokens = [];
        for (const row of rows?.length ? rows : [undefined])
          tokens.push(await staff(role, row));
        return tokens;
      }
      const cooks =
        c.clients && c.orders ? await team("COOK", accounts.cooks) : [];
      const bosses = c.managers ? await team("MANAGER", accounts.managers) : [];
      if (ended || s.stop) throw stop;
      await guard("save", run);
      registered = true;
      for (let i = 0; cooks.length && i < c.cooks; i++)
        launch(() => kitchen(cooks[i % cooks.length]));
      for (let i = 0; i < c.managers; i++)
        launch(() => manager(bosses[i % bosses.length]));
      for (const row of accounts.readers ?? []) launch(() => reader(row));
      launch(async () => {
        for (let i = 0; i < c.clients; i++) {
          launch(() => customer(accounts.clients?.[i]));
          if (c.ramp) await delay(c.ramp);
        }
      });
    }
    s.phase = "running";
    for (let i = 0; i < c.streams; i++) launch(browse);
    while (!ended) await sleep(100);
  } catch (e) {
    if (e !== stop) s.message = e.message;
  } finally {
    ended = true;
    clearInterval(timer);
    s.phase = "cleaning";
    await Promise.all(workers);
    for (const { cookie: logout, path } of sessions.filter((s) => s.cookie))
      try {
        await api(path + "/logout", { logout, method: "POST" });
      } catch {
        s.message += " Ошибка выхода из аккаунта.";
      }
    if (registered) await guard("clean", run);
    s.paused = false;
    s.phase = s.message ? "error" : "finished";
  }
}
