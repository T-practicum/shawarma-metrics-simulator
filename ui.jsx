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
import { GlassButton } from "./glass/glass-button";
import { GlassTabs } from "./glass/glass-tabs";
import { Switch } from "./glass/controls/Switch";
import { RangeSlider } from "./glass/controls/RangeSlider";
import { defaults, groups, rate } from "./settings.mjs";
const accents = ["#3266ee", "#8050db", "#e76a21", "#009881"];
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
        {[0, 0.25, 0.5, 0.75, 1].map((n) => (
          <g key={n}>
            <text x="0" y={y(max * n) + 4}>
              {+(max * n).toFixed(1)}
            </text>
            <path
              d={"M35 " + y(max * n) + "h600"}
              stroke="#cfdaee"
              strokeDasharray="3 4"
            />
          </g>
        ))}
        <g transform="translate(35)">
          <polygon points={"0,152 " + points + " 600,152"} fill="#e1eaff" />
          <polyline
            points={points}
            fill="none"
            stroke="#3266ee"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <polyline
            points={actual}
            strokeDasharray="6 3"
            fill="none"
            stroke="#008875"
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
const profiles = [
  { value: "wave", label: "Волны" },
  { value: "flat", label: "Ровно" },
  { value: "peak", label: "Пик" },
];
function RoleSettings({ index, config, busy, apply }) {
  const [title, fields] = groups[index];
  const Icon = icons[index];
  function reset() {
    const keys = fields.map(([key]) => key);
    if (index === 0) keys.push("profile", "write");
    apply(Object.fromEntries(keys.map((key) => [key, preset[key]])));
  }
  return (
    <div
      className="column"
      style={{ "--accent": accents[index] }}
      role="group"
      aria-label={title}
    >
      <div className="role">
        <Icon size={20} />
        <h3>{title}</h3>
        <button
          className="restore"
          type="button"
          disabled={busy}
          onClick={reset}
          title={"Сбросить: " + title}
          aria-label={"Сбросить: " + title}
        >
          <RotateCcw size={15} />
        </button>
      </div>
      <div inert={busy || undefined} className="controls">
        {fields.map(([key, label, min, max, , unit]) => (
          <div key={key} className="field">
            <RangeSlider
              size="sm"
              theme="light"
              color={accents[index]}
              startIcon="none"
              endIcon="none"
              label={label + ", " + unit}
              min={min}
              max={max}
              step={1}
              value={config[key]}
              onChange={(v) => apply({ [key]: v })}
            />
          </div>
        ))}
        {!index && (
          <>
            <GlassTabs
              className="w-full"
              size="sm"
              aria-label="Профиль нагрузки"
              options={profiles}
              value={config.profile}
              onValueChange={(profile) => apply({ profile })}
            />
            <div className="mode">
              <Switch
                theme="light"
                color={accents[0]}
                label="Реальные заказы"
                description={
                  config.write
                    ? "Запись и очистка на точке [SIM]"
                    : "Только чтение сайта и API"
                }
                checked={config.write}
                onChange={(write) => apply({ write })}
              />
            </div>
          </>
        )}

        {index === 3 && (
          <p className="note">
            {config.managers === 0
              ? "Наблюдение отключено."
              : "Менеджеры проверяют очередь заказов на тестовой точке."}
          </p>
        )}
      </div>
    </div>
  );
}
function App() {
  const [cfg, set] = useState(preset),
    [s, status] = useState({}),
    [err, error] = useState(""),
    [sending, send] = useState(false);
  const busy = s.busy || sending;
  const c = s.busy ? s.config || cfg : cfg;
  const change = (obj) => {
    set((prev) => ({ ...prev, ...obj }));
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
        <span className={"state " + (s.paused && s.busy ? "paused" : s.phase)}>
          <i />
          {s.paused && s.busy ? "Пауза" : labels[s.phase] || "Подключение"}
        </span>
      </div>
      <div className="layout">
        <div className="panel settings">
          {groups.map(([name], index) => (
            <RoleSettings
              key={name}
              index={index}
              config={c}
              busy={busy}
              apply={change}
            />
          ))}
        </div>
        <section>
          <div className="panel telemetry">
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
          </div>
          <div className="panel run">
            <div className="row">
              <h2>
                <Timer size={20} />
                {time(result.elapsed || 0)}{" "}
                <small>/ {time(report.minutes * 60)}</small>
              </h2>
              <small>{(result.history || []).at(-1) || 0} RPS</small>
            </div>
            <progress value={result.elapsed || 0} max={report.minutes * 60} />
            <small className="scope">
              {report.write
                ? "Клиенты и персонал работают на точке [SIM]."
                : "Для оформления заказов и работы персонала включите «Реальные заказы» в общих параметрах."}
            </small>
            <div className="actions">
              {pending ? (
                <GlassButton
                  size="lg"
                  material="tinted"
                  className="bg-[#2459df] text-white flex-1"
                  onClick={() => command("clean")}
                >
                  Повторить очистку
                </GlassButton>
              ) : (
                <GlassButton
                  size="lg"
                  material="tinted"
                  className="bg-[#2459df] text-white flex-1"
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
                </GlassButton>
              )}
              <GlassButton
                size="lg"
                material="tinted"
                className="bg-rose-100 text-rose-900 flex-1"
                disabled={!s.busy || s.phase === "cleaning"}
                onClick={() => command("stop")}
              >
                <Square size={15} />
                Остановить
              </GlassButton>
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
          </div>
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
