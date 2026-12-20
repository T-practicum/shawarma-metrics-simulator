import { randomUUID, randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { rate } from "./settings.mjs";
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
export async function simulate(s, c, env, guard, request = fetch) {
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
      staff = false,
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
          inflight >= 8)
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
    if (token) headers.Authorization = "Bearer " + token;
    if (key) headers["Idempotency-Key"] = key;
    if (body) headers["Content-Type"] = "application/json";
    if (logout) headers.Cookie = logout;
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
      if (staff) {
        const cookie = res.headers.get("set-cookie")?.split(";")[0];
        if (cookie) sessions.push(cookie);
      }
      const result =
        text && res.headers.get("content-type")?.includes("json")
          ? JSON.parse(text)
          : null;
      consecutive = 0;
      return result;
    } catch (e) {
      s.errors++;
      if (++consecutive >= 3 || !expected) throw e;
    } finally {
      inflight--;
      s.requests++;
      times.push(performance.now() - started);
    }
  }
  const api = (path, opts) => http("/api/v1" + path, opts);
  const launch = (fn) =>
    workers.push(
      fn().catch((e) => {
        if (e !== stop) {
          s.message = e.message;
          ended = true;
        }
      }),
    );
  async function staff(role) {
    const login = await api("/business/auth/login", {
      body: {
        username: env[role + "_USER"],
        password: env[role + "_PASSWORD"],
      },
      staff: true,
    });
    const token = login.access_token;
    const me = await api("/business/auth/me", { token });
    if (me.place_id !== place || me.role !== role)
      throw Error("Проверьте роль и точку сотрудника");
    return token;
  }
  async function customer() {
    const phone = "+7000" + String(randomInt(10000000)).padStart(7, "0"),
      password = randomUUID();
    await api("/auth/register", {
      body: { phone, password, name: "SIM-" + run },
    });
    s.clients++;
    const { access_token: token } = await api("/auth/login", {
      body: { phone, password },
    });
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
        await patch("CANCELLED", { cancellation_reason: "CLIENT_CANCELLED" });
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
  async function browse() {
    while (!ended) {
      const x = Math.random() * 100;
      if (x < c.errors / 2) await api("/cart", { expected: 401 });
      else if (x < c.errors)
        await api("/business/places/9223372036854775807", { expected: 404 });
      else if (x < 22) await http("/");
      else if (x < 60 || !place) await api("/business/places");
      else await api("/places/" + place + "/menu");
    }
  }
  let prev = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    if (!s.paused) clock += now - prev;
    prev = now;
    if (Math.floor(clock / 1000) > s.elapsed) {
      s.elapsed = Math.floor(clock / 1000);
      s.history.push(s.requests - last);
      last = s.requests;
      const sorted = times.slice(-500).sort((a, b) => a - b);
      s.p95 = Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1] || 0);
    }
    if (clock >= c.minutes * 60000 || s.stop) ended = true;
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
      if (
        !env.COOK_USER ||
        !env.COOK_PASSWORD ||
        (c.managers && (!env.MANAGER_USER || !env.MANAGER_PASSWORD))
      )
        throw Error("Заполните учётные данные сотрудников в .env");
      const cook = await staff("COOK"),
        boss = c.managers ? await staff("MANAGER") : null;
      await guard("save", run);
      registered = true;
      for (let i = 0; i < c.cooks; i++) launch(() => kitchen(cook));
      for (let i = 0; i < c.managers; i++) launch(() => manager(boss));
      launch(async () => {
        for (let i = 0; i < c.clients; i++) {
          launch(customer);
          await delay(2);
        }
      });
    }
    s.phase = "running";
    for (let i = 0; i < Math.min(4, c.clients); i++) launch(browse);
    while (!ended) await sleep(100);
  } catch (e) {
    if (e !== stop) s.message = e.message;
  } finally {
    ended = true;
    clearInterval(timer);
    s.phase = "cleaning";
    await Promise.all(workers);
    for (const logout of sessions)
      try {
        await api("/business/auth/logout", { logout, method: "POST" });
      } catch {
        s.message += " Ошибка выхода сотрудника.";
      }
    if (registered) await guard("clean", run);
    s.paused = false;
    s.phase = s.message ? "error" : "finished";
  }
}
