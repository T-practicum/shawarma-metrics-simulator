import { useEffect, useRef, useState } from "react";

async function request(action, accounts) {
  const res = await fetch("/accounts/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accounts }),
    keepalive: true,
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.message);
  return result;
}
export function useAccounts(setConfig) {
  const [accounts, set] = useState({});
  const [notice, message] = useState("Загрузка аккаунтов…");
  const [ready, enable] = useState(false);
  const pending = useRef(null);
  const timer = useRef();
  const sequence = useRef(0);
  async function flush() {
    clearTimeout(timer.current);
    const rows = pending.current;
    if (!rows) return;
    pending.current = null;
    const version = sequence.current;
    try {
      await request(
        Object.values(rows).flat().length ? "save" : "delete",
        rows,
      );
      if (version === sequence.current)
        message(
          Object.values(rows).flat().length
            ? "Сохранено в .accounts.json"
            : "Аккаунты удалены",
        );
    } catch (e) {
      if (version === sequence.current) message("Не сохранено. " + e.message);
    }
  }
  function update(rows, immediate = false) {
    set(rows);
    sequence.current++;
    message("Сохранение…");
    pending.current = rows;
    clearTimeout(timer.current);
    if (immediate) flush();
    else timer.current = setTimeout(flush, 350);
  }
  useEffect(() => {
    request("read")
      .then((rows) => {
        set(rows);
        setConfig((prev) => {
          const next = { ...prev };
          for (const key of ["clients", "managers", "cooks"])
            next[key] = Math.max(next[key], rows[key]?.length || 0);
          return next;
        });
        message(
          "Автосохранение в .accounts.json · Пароли хранятся открытым текстом",
        );
        enable(true);
      })
      .catch((e) => message("Аккаунты не загружены. " + e.message));
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);
  return { accounts, setAccounts: update, notice, ready };
}
