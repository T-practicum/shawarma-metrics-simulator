export const groups = [
  [
    "Общие параметры",
    [
      ["minutes", "Минуты", 0, Number.MAX_SAFE_INTEGER / 60000, 5, "мин"],
      ["seconds", "Секунды", 0, 59, 0, "с"],
      ["rps", "Предел нагрузки", 1, 30, 6, "RPS"],
      ["parallel", "Одновременные запросы", 1, 8, 8, "шт."],
    ],
  ],
  [
    "Клиенты",
    [
      ["clients", "Число клиентов", 0, 20, 4, "чел."],
      ["orders", "Заказов на клиента", 0, 4, 1, "шт."],
      ["interval", "Между заказами", 61, 180, 65, "с"],
      ["ramp", "Старт клиентов каждые", 0, 300, 2, "с"],
      ["cancel", "Вероятность отмены", 0, 100, 3, "%"],
    ],
  ],
  [
    "Кухня",
    [
      ["cooks", "Параллельных заказов", 1, 6, 2, "шт."],
      ["wait", "Приём заказа", 1, 1800, 8, "с"],
      ["cook", "Приготовление", 2, 3600, 25, "с"],
      ["give", "Выдача", 1, 60, 5, "с"],
    ],
  ],
  [
    "Менеджеры",
    [
      ["managers", "Наблюдатели очереди", 0, 3, 1, "чел."],
      ["poll", "Интервал проверки", 5, 90, 20, "с"],
    ],
  ],
  [
    "Фоновый трафик",
    [
      ["streams", "Потоки", 0, 8, 4, "шт."],
      ["errors", "Доля 401 и 404", 0, 5, 2, "%"],
      ["gap", "Пауза между запросами", 0, 30, 0, "с"],
      ["menuShare", "Доля меню без ошибок", 0, 100, 40, "%"],
    ],
  ],
];
export const reasons = {
  CLIENT_CANCELLED: "Клиент передумал",
  TECHNICAL_FAILURE: "Технический сбой",
  OUT_OF_STOCK: "Нет ингредиентов",
  KITCHEN_OVERLOADED: "Кухня перегружена",
};
export const duration = (c) => c.minutes * 60 + c.seconds;
export const defaults = {
  reason: "CLIENT_CANCELLED",
  ...Object.fromEntries(
    groups.flatMap((g) => g[1].map(([key, , , , v]) => [key, v])),
  ),
};
export function valid(c) {
  return (
    c &&
    duration(c) > 0 &&
    (c.write || c.streams > 0) &&
    typeof c.reason === "string" &&
    Object.hasOwn(reasons, c.reason) &&
    ["wave", "flat", "peak"].includes(c.profile) &&
    typeof c.write === "boolean" &&
    groups.every((g) =>
      g[1].every(
        ([k, , min, max]) =>
          Number.isInteger(c[k]) && c[k] >= min && c[k] <= max,
      ),
    )
  );
}
export function rate(c, t) {
  const x = t / Math.max(1, duration(c) || 0);
  return (
    c.rps *
    (c.profile === "flat"
      ? 1
      : c.profile === "peak"
        ? x >= 0.35 && x < 0.65
          ? 1
          : 0.2
        : 0.57 -
          0.32 * Math.cos(x * 4 * Math.PI) +
          0.1 * Math.sin(x * 16 * Math.PI))
  );
}
export const roles = {
  clients: "Временные клиенты",
  readers: "Существующие клиенты",
  cooks: "Повара",
  managers: "Менеджеры",
};
export function parseRun(input) {
  const c = Object.fromEntries(
    [...Object.keys(defaults), "profile", "write"].map((k) => [k, input[k]]),
  );
  if (!valid(c)) throw Error("Проверьте время, потоки и параметры нагрузки");
  const accounts = {};
  for (const [role, title] of Object.entries(roles)) {
    const rows = c.write ? (input.accounts?.[role] ?? []) : [];
    const customer = role === "clients" || role === "readers";
    if (
      !Array.isArray(rows) ||
      rows.length > (c[role] ?? 20) ||
      new Set(rows.map((r) => r?.login)).size !== rows.length ||
      rows.some(
        (r) =>
          typeof r?.login !== "string" ||
          !r.login.trim() ||
          r.login.length > 128 ||
          typeof r.password !== "string" ||
          !r.password ||
          Array.from(r.password).length > 64 ||
          (customer && !/^\+7000\d{7}$/.test(r.login)) ||
          (role === "clients" && Array.from(r.password).length < 8),
      )
    )
      throw Error(title + " — проверьте число аккаунтов, логины и пароли");
    accounts[role] = rows;
  }
  if (
    accounts.clients.some((a) =>
      accounts.readers.some((b) => a.login === b.login),
    )
  )
    throw Error("Телефон уже указан у существующего клиента");
  if (
    c.write &&
    !c.clients &&
    !accounts.readers.length &&
    !c.managers &&
    !c.streams
  )
    throw Error("Добавьте участников или включите фон");
  return { config: c, accounts };
}
