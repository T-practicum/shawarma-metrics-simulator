import { createServer } from "node:http";
import { readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { initial, simulate } from "./engine.mjs";
import { vault, accountFile } from "./vault.mjs";
import { parseRun } from "./settings.mjs";
if (existsSync(".env")) process.loadEnvFile(".env");
const env = process.env,
  host = "127.0.0.1:8090";
const pending = ".pending.json";
const target = env.BASE_URL || "";
const identity = [target, env.SSH_ALIAS, env.PLACE_ID, env.ITEM_ID].join("|");
const accountsStore = vault(
  accountFile(JSON.stringify([target, env.PLACE_ID])),
);
let state = initial(),
  busy = false;
async function guard(action, run) {
  if (action === "save") {
    writeFileSync(pending, JSON.stringify({ run, identity }), {
      flag: "wx",
      mode: 0o600,
    });
    return;
  }
  if (
    !/^[a-zA-Z0-9][\w.-]*$/.test(env.SSH_ALIAS || "") ||
    !/^\d+$/.test(env.PLACE_ID) ||
    !/^\d+$/.test(env.ITEM_ID) ||
    !/^([a-f0-9]{32})$/.test(run)
  )
    throw Error("Проверьте параметры SSH и точки");
  const { stdout } = await promisify(execFile)(
    "ssh",
    [
      "-oBatchMode=yes",
      "-oStrictHostKeyChecking=yes",
      env.SSH_ALIAS,
      action,
      env.PLACE_ID,
      env.ITEM_ID,
      run,
    ],
    { timeout: 25000 },
  ).catch(() => {
    throw Error("Ошибка SSH. Проверьте доступ и журнал guard на сервере.");
  });
  if (stdout.trim() !== "OK") throw Error("Сервер не подтвердил операцию");
  if (action === "clean") unlinkSync(pending);
}
function start(task) {
  busy = true;
  task()
    .catch((e) => {
      state.phase = "error";
      state.message = e.message;
    })
    .finally(() => (busy = false));
}
const files = {
  "/": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/app.css": ["app.css", "text/css"],
};
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  try {
    if (req.headers.host !== host) throw Error("Откройте http://" + host);
    if (req.method === "GET" && Object.hasOwn(files, req.url)) {
      const [name, type] = files[req.url];
      res.setHeader("Content-Type", type + "; charset=utf-8");
      return res.end(readFileSync("public/" + name));
    }
    res.setHeader("Content-Type", "application/json");
    if (
      req.method === "POST" &&
      req.headers.origin === "http://" + host &&
      req.headers["content-type"] === "application/json"
    ) {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536) throw Error("Слишком большой запрос");
      }
      let input;
      try {
        input = JSON.parse(body);
      } catch {
        throw Error("Некорректный запрос");
      }
      if (
        ["/accounts/read", "/accounts/save", "/accounts/delete"].includes(
          req.url,
        )
      ) {
        const action = req.url.split("/").pop();
        return res.end(
          JSON.stringify(await accountsStore(action, input.accounts)),
        );
      }
      if (
        ["/start", "/run"].includes(req.url) &&
        !busy &&
        !existsSync(pending)
      ) {
        if (
          input.write &&
          Object.values(input.accounts ?? {})
            .flat()
            .some((row) => row?.saved)
        ) {
          input.accounts = await accountsStore("run", input.accounts);
          if (busy || existsSync(pending)) throw Error("Операция недоступна");
        }
        const { config, accounts } = parseRun(input);
        if (!/^https:\/\/[a-z\d.-]+(:\d+)?$/i.test(target))
          throw Error("Заполните BASE_URL в .env и проверьте настройки");
        state = { ...initial(), phase: "checking", config };
        start(() => simulate(state, config, env, guard, fetch, accounts));
      } else if (req.url === "/clean" && !busy && existsSync(pending)) {
        const saved = JSON.parse(readFileSync(pending));
        if (saved.identity !== identity)
          throw Error("Восстановите исходные настройки стенда");
        state.phase = "cleaning";
        start(async () => {
          await guard("clean", saved.run);
          state = initial();
        });
      } else if (req.url === "/pause" && state.phase === "running")
        state.paused = !state.paused;
      else if (req.url === "/stop" && busy) {
        state.stop = true;
        state.paused = false;
      } else throw Error("Операция недоступна");
    } else if (req.url !== "/state" || req.method !== "GET")
      throw Error("Нет доступа");
    res.end(
      JSON.stringify({
        ...state,
        busy,
        pending: existsSync(pending),
        target,
        place: env.PLACE_ID,
      }),
    );
  } catch (e) {
    res.statusCode = 400;
    res.end(JSON.stringify({ message: e.message }));
  }
}).listen(8090, "127.0.0.1", () => console.log("http://" + host));
