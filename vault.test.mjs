import { test } from "node:test";
import assert from "node:assert/strict";
import { vault } from "./vault.mjs";
test("credentials survive reopening, stay out of responses and resolve by role and login", async () => {
  let data = {};
  const access = async (action, input) => {
    if (action === "save") data = input;
    if (action === "delete") data = {};
    return data;
  };
  const account = { login: "chef", password: "secret fixture" };
  await vault(access)("save", { cooks: [account] });
  const session = vault(access);
  const rows = await session("read");
  assert.deepEqual(rows.cooks, [{ login: "chef", password: "", saved: true }]);
  await session("save", {
    ...rows,
    managers: [{ login: "boss", password: "another" }],
  });
  assert.deepEqual((await session("run", rows)).cooks, [account]);
  await assert.rejects(session("run", { managers: rows.cooks }));
  await assert.rejects(
    session("run", { cooks: [{ ...rows.cooks[0], login: "other" }] }),
  );
  await session("delete");
  assert.deepEqual(data, {});
  await assert.rejects(session("run", rows));
});

import { accountFile } from "./vault.mjs";
import {
  mkdtemp,
  readFile,
  writeFile,
  stat,
  rm,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("file survives restart and isolates credentials by stand and place", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "shaw-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, ".accounts.json");
  const open = (id) => vault(accountFile(id, path));
  const row = { login: "повар", password: "тест 🔑" };
  await open("a")("save", { cooks: [row] });
  assert.deepEqual(await readdir(dir), [".accounts.json"]);
  if (process.platform !== "win32")
    assert.equal((await stat(path)).mode & 0o777, 0o600);
  const restored = await open("a")("read");
  assert.equal(restored.cooks[0].password, "");
  assert.deepEqual((await open("a")("run", restored)).cooks, [row]);
  assert.deepEqual((await open("b")("read")).cooks, []);
  await open("b")("save", { managers: [row] });
  await open("a")("delete");
  assert.equal((await open("b")("read")).managers.length, 1);
  await open("b")("delete");
  assert.deepEqual(await readdir(dir), []);
  await writeFile(path, "broken");
  await assert.rejects(open("a")("save", { cooks: [row] }));
  assert.equal(await readFile(path, "utf8"), "broken");
});
