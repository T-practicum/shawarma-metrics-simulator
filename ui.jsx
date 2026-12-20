import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  SlidersHorizontal,
  Users,
  ChefHat,
  BriefcaseBusiness,
  Play,
  Pause,
  Square,
  Timer,
  Orbit,
  RotateCcw,
} from "lucide-react";
import { GlassCard } from "./glass/glass-card";
import { defaults, groups, rate } from "./settings.mjs";
const icons = [SlidersHorizontal, Users, ChefHat, BriefcaseBusiness];
const labels = {
  idle: "Ожидание",
  checking: "Проверка",
  running: "Запущено",
  cleaning: "Очистка",
  error: "Ошибка",
  finished: "Завершено",
};
const time = (t) =>
  [Math.floor(t / 60), Math.floor(t % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
const preset = { ...defaults, profile: "wave", write: false };
function Chart({ c, s }) {
  const total = c.minutes * 60,
    max = Math.max(c.rps, ...(s.history || [])),
    x = (t) => (t * 600) / total,
    y = (n) => 152 - (n * 145) / max;
  const points = Array.from({ length: 241 }, (_, i) =>
    [i * 2.5, y(rate(c, (total * i) / 240))].join(","),
  ).join(" ");
  const actual = (s.history || [])
    .map((v, i) => [x(i + 1), y(v)].join(","))
    .join(" ");
  return (
    <div className="plot">
      <svg
        viewBox="0 0 640 164"
        preserveAspectRatio="none"
        role="img"
        aria-label="График запросов в секунду"
      >
        <defs>
          <linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#497aff" stopOpacity=".32" />
            <stop offset="1" stopColor="#497aff" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((n) => (
          <g key={n}>
            <text x="0" y={y(max * n) + 4}>
              {+(max * n).toFixed(1)}
            </text>
            <path
              d={"M35 " + y(max * n) + "h600"}
              stroke="#bfcede"
              strokeDasharray="3 4"
            />
          </g>
        ))}
        <g transform="translate(35)">
          <polygon points={"0,152 " + points + " 600,152"} fill="url(#wash)" />
          <polyline
            points={points}
            fill="none"
            stroke="#3668ef"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <polyline
            points={actual}
            fill="none"
            stroke="#028477"
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </g>
      </svg>
      <div>
        {[0, 0.25, 0.5, 0.75, 1].map((n) => (
          <span key={n}>{time(total * n)}</span>
        ))}
      </div>
    </div>
  );
}
function App() {
  const [cfg, set] = useState(preset),
    [s, status] = useState({}),
    [tab, select] = useState(0),
    [err, error] = useState(""),
    [sending, send] = useState(false);
  const busy = s.busy || sending;
  const c = s.busy ? s.config || cfg : cfg;
  const change = (obj) => {
    set({ ...cfg, ...obj });
    if (!s.busy) selectHistory(false);
  };
  const [history, selectHistory] = useState(true);
  async function command(name) {
    const post = name !== "state";
    if (post) send(true);
    try {
      const res = await fetch(
        "/" + name,
        post
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(cfg),
            }
          : {},
      );
      const data = await res.json();
      if (!res.ok) throw Error(data.message);
      status(data);
      if (data.busy && data.config) set(data.config);
      if (post) {
        error("");
        selectHistory(true);
      }
    } catch (e) {
      error(e.message);
    } finally {
      if (post) send(false);
    }
  }
  useEffect(() => {
    command("state");
    let t = setInterval(() => command("state"), 1000);
    return () => clearInterval(t);
  }, []);
  const result = history || s.busy ? s : {};
  const report = result.config || c;
  const pending = s.pending && !s.busy;
  return (
    <main data-enter="">
      <header>
        <span className="logo">
          <Activity size={25} />
        </span>
        <b>
          Shawarma <em>Simulator</em>
        </b>
        <small className="host">
          <Orbit size={17} />
          {s.target || "Сервер не задан"}
          {s.place > 0 ? " · точка " + s.place : ""}
        </small>
      </header>
      <div className="headline">
        <h1>Симуляция нагрузки</h1>
        <span className={"state " + s.phase}>
          <i />
          {s.paused && s.busy ? "Пауза" : labels[s.phase] || "Подключение"}
        </span>
      </div>
      <div className="layout">
        <GlassCard tint={0.78} className="panel settings">
          <div className="row">
            <h2>Параметры</h2>
            <button
              disabled={busy}
              className="reset"
              onClick={() => {
                change(preset);
                select(0);
              }}
            >
              <RotateCcw size={14} />
              Сбросить
            </button>
          </div>
          <fieldset disabled={busy}>
            <div className="profiles">
              {[
                ["wave", "Волны", "M1 14Q6 1 11 10T21 6"],
                ["flat", "Ровно", "M1 10H21"],
                ["peak", "Пик", "M1 15H7V4H15V15H21"],
              ].map(([key, title, d]) => (
                <button
                  key={key}
                  aria-pressed={c.profile === key}
                  onClick={() => change({ profile: key })}
                >
                  <svg width="22" height="20">
                    <path
                      d={d}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    />
                  </svg>
                  {title}
                </button>
              ))}
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={c.write}
                onChange={(e) => change({ write: e.target.checked })}
              />
              <span>
                Реальные заказы
                <small>
                  {c.write
                    ? "Регистрация и очистка на точке [SIM]"
                    : "Только GET к сайту и API"}
                </small>
              </span>
            </label>
          </fieldset>
          <nav>
            {groups.map(([name], i) => {
              const Icon = icons[i];
              return (
                <button
                  key={i}
                  aria-pressed={tab === i}
                  onClick={() => select(i)}
                >
                  <Icon size={20} />
                  {i ? name : "Общие"}
                </button>
              );
            })}
          </nav>
          <fieldset disabled={busy}>
            {groups[tab][1].map(([key, label, min, max, , unit]) => (
              <label className="slider" key={key}>
                <span>
                  {label}
                  <b>
                    {c[key]} {unit}
                  </b>
                </span>
                <input
                  aria-label={label}
                  type="range"
                  min={min}
                  max={max}
                  value={c[key]}
                  onChange={(e) => change({ [key]: +e.target.value })}
                  style={{
                    "--pct": ((c[key] - min) * 100) / (max - min) + "%",
                  }}
                />
              </label>
            ))}
          </fieldset>
          {tab > 0 && !c.write && (
            <small>
              {tab === 1 ? "Для регистрации и оформления" : "Для участия роли"}{" "}
              включите реальные заказы.
            </small>
          )}
        </GlassCard>
        <section>
          <GlassCard tint={0.8} className="panel telemetry">
            <div className="row">
              <h2>
                Нагрузка <small>RPS</small>
              </h2>
              <div className="legend">
                <i />
                План
                <i />
                Факт
              </div>
            </div>
            <Chart c={report} s={result} />
            <div className="stats">
              {[
                ["Запросы", result.requests],
                ["Заказы", result.orders],
                ["Ошибки", result.errors],
                ["p95, мс", result.p95],
              ].map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <strong>{v || 0}</strong>
                </div>
              ))}
            </div>
          </GlassCard>
          <GlassCard tint={0.8} className="panel run">
            <div className="row">
              <h2>
                <Timer size={20} />
                {time(result.elapsed || 0)}{" "}
                <small>/ {time(report.minutes * 60)}</small>
              </h2>
              <small>{(result.history || []).at(-1) || 0} RPS</small>
            </div>
            <progress value={result.elapsed || 0} max={report.minutes * 60} />
            <div className="actions">
              {pending ? (
                <button className="primary" onClick={() => command("clean")}>
                  Повторить очистку
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={
                    sending || !s.phase || (s.busy && s.phase !== "running")
                  }
                  onClick={() => {
                    if (
                      !s.busy &&
                      c.write &&
                      !confirm(
                        "Создать тестовые аккаунты и заказы на " +
                          s.target +
                          " для точки " +
                          s.place +
                          "? После остановки записи будут удалены.",
                      )
                    )
                      return;
                    command(s.busy ? "pause" : "start");
                  }}
                >
                  {s.busy && !s.paused ? (
                    <Pause size={17} />
                  ) : (
                    <Play size={17} />
                  )}{" "}
                  {s.busy ? (s.paused ? "Продолжить" : "Пауза") : "Запустить"}
                </button>
              )}
              <button
                disabled={!s.busy || s.phase === "cleaning"}
                onClick={() => command("stop")}
              >
                <Square size={15} />
                Остановить
              </button>
            </div>
            <small role="status">
              {err ||
                s.message ||
                (pending
                  ? "Остались данные прогона. Повторите очистку."
                  : !s.target
                    ? "Укажите BASE_URL в .env и перезапустите сервер."
                    : s.phase === "finished" && history && report.write
                      ? "Очистка подтверждена сервером."
                      : c.write
                        ? "После остановки сервер очистит тестовые записи."
                        : "В этом режиме данные не изменяются.")}
            </small>
          </GlassCard>
        </section>
      </div>
      <footer>
        <span>
          Регистрации <b>{result.clients || 0}</b>
        </span>
        <span>
          Выдано <b>{result.done || 0}</b>
        </span>
        <span>
          Отменено <b>{result.cancelled || 0}</b>
        </span>
        <span>
          Плановые 401 / 404 <b>{result.expected || 0}</b>
        </span>
      </footer>
    </main>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
