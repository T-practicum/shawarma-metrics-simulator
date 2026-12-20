export const groups = [
  [
    "Общие параметры",
    [
      ["minutes", "Длительность", 1, 12, 5, "мин"],
      ["rps", "Предел нагрузки", 1, 30, 6, "RPS"],
      ["errors", "Доля 401 и 404", 0, 5, 2, "%"],
    ],
  ],
  [
    "Клиенты",
    [
      ["clients", "Число клиентов", 1, 20, 4, "чел."],
      ["orders", "Заказов на клиента", 0, 4, 1, "шт."],
      ["interval", "Между заказами", 61, 180, 65, "с"],
      ["cancel", "Вероятность отмены", 0, 100, 3, "%"],
    ],
  ],
  [
    "Кухня",
    [
      ["cooks", "Параллельных заказов", 1, 6, 2, "шт."],
      ["wait", "Приём заказа", 1, 60, 8, "с"],
      ["cook", "Приготовление", 2, 120, 25, "с"],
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
];
export const defaults = Object.fromEntries(
  groups.flatMap((g) => g[1].map(([key, , , , v]) => [key, v])),
);
export function valid(c) {
  return (
    c &&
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
  const x = t / (60 * c.minutes);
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
