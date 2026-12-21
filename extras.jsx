import React, { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { incidents } from "./incidents.mjs";
import { roles, defaults, groups } from "./settings.mjs";
export function Catalog({ busy, change }) {
  const [index, pick] = useState(0);
  const [id, title, condition, action] = incidents[index];
  const manual = typeof action === "string";
  const names = Object.fromEntries(
    groups.flatMap(([, fields]) =>
      fields.map(([k, label, , , , unit]) => [k, [label, unit]]),
    ),
  );
  return (
    <div className="panel catalog">
      <div>
        <div className="row">
          <h3>Инциденты</h3>
          <small>
            {index + 1} / {incidents.length}
          </small>
        </div>
        <div className="navline">
          <button
            aria-label="Предыдущий инцидент"
            onClick={() =>
              pick((index + incidents.length - 1) % incidents.length)
            }
          >
            <ChevronLeft size={17} />
          </button>
          <select
            aria-label="Инцидент"
            value={index}
            onChange={(e) => pick(+e.target.value)}
          >
            {incidents.map(([key, label], i) => (
              <option key={key} value={i}>
                {label}
              </option>
            ))}
          </select>
          <button
            aria-label="Следующий инцидент"
            onClick={() => pick((index + 1) % incidents.length)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
        <small>{id}</small>
      </div>
      <div aria-live="polite">
        <h3>{manual ? "Ручная проверка" : "Сценарий с заказами"}</h3>
        <p>{condition}</p>
        {id.startsWith("Slow") && (
          <small>
            Проверьте, что у гистограммы есть конечная граница выше порога p95.
          </small>
        )}
        {manual ? (
          <ol>
            {action.split(". ").map((step) => (
              <li key={step}>{step}</li>
            ))}
            <li>
              Проверьте состояние правила на изолированном стенде или результат
              теста.
            </li>
          </ol>
        ) : (
          <small>
            {Object.entries(action)
              .filter(([k]) => names[k])
              .map(([k, v]) => names[k][0] + " " + v + " " + names[k][1])
              .join(" · ")}
          </small>
        )}
      </div>
      {!manual && (
        <button
          className="apply"
          disabled={busy}
          onClick={() =>
            change({ ...defaults, write: true, profile: "flat", ...action })
          }
        >
          Применить настройки
        </button>
      )}
    </div>
  );
}
export function Accounts({ accounts, setAccounts, c, busy, notice, ready }) {
  return (
    <details className="panel accounts">
      <summary>
        Тестовые аккаунты · {Object.values(accounts).flat().length}
      </summary>
      <p>
        Для работы аккаунтов включите «Реальные заказы». Данные сохраняются для
        этого стенда и точки. Используйте только тестовые пароли.
      </p>
      <div className="row">
        <small role="status">{notice}</small>
        <button
          disabled={busy || !ready || !Object.values(accounts).flat().length}
          onClick={() => {
            if (
              confirm(
                "Удалить все сохранённые аккаунты этой точки из файла .accounts.json?",
              )
            )
              setAccounts({}, true);
          }}
        >
          <Trash2 size={15} />
          Удалить все
        </button>
      </div>
      <div className="accountGrid">
        {Object.entries(roles).map(([key, title], i) => {
          const rows = accounts[key] || [];
          const update = (list) => setAccounts({ ...accounts, [key]: list });
          return (
            <fieldset key={key} disabled={busy || !ready}>
              <h3>{title}</h3>
              <small>
                {
                  [
                    "Свободные +7000 и ещё 7 цифр. Пароль 8–64 символа. Остальных создадим автоматически. После прогона удалим.",
                    "Номера +7000 и ещё 7 цифр. Только просмотр меню, корзины и заказов с интервалом менеджеров.",
                    "Нужны при заказах на [SIM]. Распределяем потоки по очереди. Без строк используем COOK из .env.",
                    "Аккаунты точки [SIM]. Без строк используем MANAGER из .env.",
                  ][i]
                }
              </small>
              {rows.map((row, j) => (
                <div className="account" key={j}>
                  {["login", "password"].map((k) => {
                    const label =
                      k === "password" ? "Пароль" : i < 2 ? "Телефон" : "Логин";
                    return (
                      <input
                        key={k}
                        type={k === "password" ? "password" : "text"}
                        autoComplete="off"
                        placeholder={
                          k === "password" && row.saved ? "Сохранён" : label
                        }
                        aria-label={title + " " + (j + 1) + " " + label}
                        value={row[k]}
                        onChange={(e) =>
                          update(
                            rows.map((a, n) =>
                              n === j
                                ? { ...a, [k]: e.target.value, saved: false }
                                : a,
                            ),
                          )
                        }
                      />
                    );
                  })}
                  <button
                    aria-label={"Удалить " + title + " " + (j + 1)}
                    onClick={() => update(rows.filter((_, n) => n !== j))}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <button
                disabled={rows.length >= (c[key] ?? 20)}
                onClick={() => update([...rows, { login: "", password: "" }])}
              >
                <Plus size={15} /> Добавить · {rows.length} из {c[key] ?? 20}
              </button>
            </fieldset>
          );
        })}
      </div>
    </details>
  );
}
