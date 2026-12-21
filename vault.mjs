import { readFile, writeFile, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { roles } from "./settings.mjs";

export function accountFile(identity, path = ".accounts.json") {
  return async (action, rows) => {
    let entries = {};
    try {
      entries = JSON.parse(await readFile(path, "utf8"));
      if (!entries || typeof entries !== "object" || Array.isArray(entries))
        throw Error();
    } catch (e) {
      if (e.code !== "ENOENT")
        throw Error(
          "Не удалось прочитать .accounts.json. Проверьте формат JSON и права доступа.",
        );
    }
    if (action === "read") return entries[identity] ?? {};
    if (action === "delete") delete entries[identity];
    else entries[identity] = rows;
    if (!Object.keys(entries).length) return rm(path, { force: true });
    const temp = path + "." + randomUUID() + ".tmp";
    try {
      await writeFile(temp, JSON.stringify(entries, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
      await rename(temp, path);
    } finally {
      await rm(temp, { force: true });
    }
  };
}
function mapRows(accounts, fn) {
  return Object.fromEntries(
    Object.keys(roles).map((role) => {
      const rows = accounts[role] ?? [];
      if (!Array.isArray(rows) || rows.length > 20)
        throw Error("Проверьте число аккаунтов");
      return [role, rows.map((row) => fn(row, role))];
    }),
  );
}
export function resolveAccounts(input, saved) {
  return mapRows(input, (row, role) => {
    let { login, password } = row;
    if (row.saved && !password) {
      const match = saved[role]?.find((a) => a.login === login && a.password);
      if (!match) throw Error("Введите пароль заново");
      password = match.password;
    }
    if (
      typeof login !== "string" ||
      typeof password !== "string" ||
      login.length > 128 ||
      password.length > 128
    )
      throw Error("Проверьте данные аккаунта");
    return { login, password };
  });
}
export function vault(access) {
  let queue = Promise.resolve();
  return (action, input) => {
    const work = queue.then(async () => {
      if (action === "delete") {
        await access("delete");
        return {};
      }
      const stored = await access("read");
      if (action === "read")
        return mapRows(stored, ({ login, password }) => ({
          login,
          password: "",
          saved: !!password,
        }));
      const rows = resolveAccounts(input, stored);
      if (action === "run") return rows;
      if (Object.values(rows).flat().length) await access("save", rows);
      else await access("delete");
      return {};
    });
    queue = work.catch(() => {});
    return work;
  };
}
