"use client";

import { useEffect, useState } from "react";
import { api, type Leaderboard, type Meta, type UserInfo, type UserStats } from "@/lib/api";
import { getCommutes, saveCommutes, type Commute } from "@/lib/commutes";
import { LANGS, setLang, useT } from "@/lib/i18n";
import { deviceId, getUsual, setUsual, type UsualTrain } from "@/lib/device";
import { levelColor, to12h } from "@/lib/levels";

export default function MePage() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [usual, setUsualState] = useState<UsualTrain | null>(null);
  const [perm, setPerm] = useState<string>("default");
  const [msg, setMsg] = useState<string | null>(null);
  const [device, setDevice] = useState("");
  const [stats, setStats] = useState<UserStats | null>(null);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [boardLine, setBoardLine] = useState("Western");
  const [commutes, setCommutes] = useState<Commute[]>([]);
  const { t, lang } = useT();

  useEffect(() => {
    setDevice(deviceId());
    api.user(deviceId()).then(setUser).catch(() => {});
    api.meta().then(setMeta).catch(() => {});
    setUsualState(getUsual());
    setCommutes(getCommutes());
    api.stats(deviceId()).then((s) => {
      setStats(s);
      if (s.month_rank) setBoardLine(s.month_rank.line);
    }).catch(() => {});
    if ("Notification" in window) setPerm(Notification.permission);
    else setPerm("unsupported");
  }, []);

  const trust = user?.trust_score ?? 0.6;

  useEffect(() => {
    api.leaderboard(boardLine, deviceId()).then(setBoard).catch(() => setBoard(null));
  }, [boardLine]);

  function updateCommutes(list: Commute[]) {
    saveCommutes(list);
    setCommutes(list);
  }

  return (
    <main className="space-y-3 px-4 pt-[calc(1rem+env(safe-area-inset-top))]">
      <h1 className="text-2xl font-bold tracking-tight">{t("you")}</h1>

      {stats && (
        <section className="grid grid-cols-3 gap-2 text-center">
          <Stat value={stats.streak_days} label="day streak" hint={stats.reported_today ? "reported today" : "report today to keep it"} />
          <Stat value={stats.week_reports} label="reports this week" />
          <Stat value={stats.helped_week} label="searches helped this week" hint={`${stats.helped_total} in total`} />
        </section>
      )}

      <section className="rounded-2xl bg-card p-4 ring-1 ring-line">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Top reporters · {board?.month ?? ""}</h2>
          <select
            value={boardLine}
            onChange={(e) => setBoardLine(e.target.value)}
            className="rounded-lg bg-paper px-2 py-1 text-sm"
            aria-label="Line"
          >
            {(meta?.lines ?? ["Western", "Central Main", "Harbour", "Trans-Harbour", "Port Line"]).map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </div>
        {stats?.month_rank && (
          <p className="mt-1 text-sm text-muted">
            You're #{stats.month_rank.rank} of {stats.month_rank.of} on the {stats.month_rank.line} line this month.
          </p>
        )}
        {board && board.top.length > 0 ? (
          <ol className="mt-2 divide-y divide-line text-sm">
            {board.top.map((r) => (
              <li key={r.rank} className={`flex justify-between py-1.5 ${r.you ? "font-semibold" : ""}`}>
                <span>
                  <span className="tabular mr-2 text-muted">{r.rank}</span>
                  {r.name}
                </span>
                <span className="tabular">{r.reports}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-muted">No reports on this line yet this month. Yours could be the first.</p>
        )}
        <p className="mt-2 text-xs text-muted">Names are anonymous: the last four characters of each device id.</p>
      </section>

      <section className="rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-semibold">{t("savedTrips")}</h2>
        {commutes.length === 0 ? (
          <p className="mt-1 text-sm text-muted">Save a trip from the Trains tab with “+ Save trip”.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line text-sm">
            {commutes.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <b>{c.name}</b>
                  <span className="block truncate text-muted">
                    {c.from} to {c.to} · leaves {to12h(c.time)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={async () => {
                      if (!c.remind && "Notification" in window && Notification.permission === "default") {
                        setPerm(await Notification.requestPermission());
                      }
                      updateCommutes(commutes.map((x) => (x.id === c.id ? { ...x, remind: !x.remind } : x)));
                    }}
                    aria-pressed={c.remind}
                    className={`rounded-lg px-2 py-1 text-xs ring-1 ${c.remind ? "bg-ink text-white ring-ink" : "ring-line"}`}
                  >
                    {c.remind ? "Reminder on" : "Remind me"}
                  </button>
                  <button onClick={() => updateCommutes(commutes.filter((x) => x.id !== c.id))} className="text-xs text-muted">
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">
          Reminders come 10 minutes before on weekdays, with the best train to take, while RailEase is open in a tab or on
          your home screen.
        </p>
      </section>

      <section className="rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-semibold">{t("language")}</h2>
        <div className="mt-2 grid grid-cols-3 gap-1.5 text-sm">
          {LANGS.map((l) => (
            <button
              key={l.id}
              onClick={() => setLang(l.id)}
              aria-pressed={lang === l.id}
              className={`rounded-lg py-2 ring-1 ${lang === l.id ? "bg-ink text-white ring-ink" : "ring-line"}`}
            >
              {l.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          Menus, buttons and crowd levels change language. Suggestions and live statuses are still in English.
        </p>
      </section>

      <section className="rounded-2xl bg-card p-4 ring-1 ring-line">
        <div className="flex items-baseline justify-between">
          <h2 className="font-semibold">Reporter trust</h2>
          <span className="tabular text-2xl font-bold">{Math.round(trust * 100)}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-paper">
          <div className="h-full rounded-full bg-ink" style={{ width: `${trust * 100}%` }} />
        </div>
        <p className="mt-2 text-sm text-muted">
          {user?.report_count ?? 0} reports so far. When your reports match what other commuters see, your score
          goes up and your reports count for more.
        </p>
        {user && user.recent.length > 0 && (
          <ul className="mt-3 divide-y divide-line text-sm">
            {user.recent.map((r, i) => (
              <li key={i} className="flex items-center justify-between py-2">
                <span>
                  {to12h(r.depart)} {r.train.destination} {r.train.kind}
                  <span className="text-muted"> · {r.station}, {r.section}</span>
                </span>
                <span
                  className="tabular flex h-6 w-6 items-center justify-center rounded text-xs font-bold text-white"
                  style={{ background: levelColor(r.level) }}
                >
                  {r.level}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-semibold">Your usual train</h2>
        {usual ? (
          <div className="mt-1 flex items-center justify-between">
            <span className="text-sm">{usual.label}</span>
            <button
              onClick={() => {
                setUsual(null);
                setUsualState(null);
              }}
              className="text-sm text-signal"
            >
              Remove
            </button>
          </div>
        ) : (
          <p className="mt-1 text-sm text-muted">Open a train on the Trains tab and tap “Set as usual”.</p>
        )}
        <div className="mt-3 flex items-center justify-between gap-3 text-sm">
          <span className="text-muted">
            {perm === "granted"
              ? "Alerts are on: we'll tell you when it's unusually packed."
              : perm === "denied"
                ? "Notifications are blocked in your browser settings."
                : perm === "unsupported"
                  ? "This browser can't show notifications."
                  : "Get an alert when your usual train is unusually packed."}
          </span>
          {perm === "default" && (
            <button
              onClick={async () => setPerm(await Notification.requestPermission())}
              className="shrink-0 rounded-lg bg-ink px-3 py-2 font-semibold text-white"
            >
              Turn on
            </button>
          )}
        </div>
      </section>

      {meta && (
        <section className="rounded-2xl bg-card p-4 text-sm ring-1 ring-line">
          <h2 className="font-semibold">How predictions work</h2>
          <p className="mt-1 text-muted">
            Each level blends live reports from the last 20 minutes with a usual level for that train, station and
            section: <span className="font-mono text-ink">w × live + (1 − w) × usual</span>, where{" "}
            <span className="font-mono text-ink">w = n / (n + 3)</span>. Three reports and the live data already
            counts for half.
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-y-1.5">
            <dt className="text-muted">Usual levels from</dt>
            <dd className="text-right">{meta.baseline_source === "model" ? `${meta.model_run?.model ?? "ML"} model` : "rules"}</dd>
            {meta.model_run && (
              <>
                <dt className="text-muted">Model error (last 7 days)</dt>
                <dd className="tabular text-right">
                  {meta.model_run.mae_model.toFixed(2)} vs rules {meta.model_run.mae_rules.toFixed(2)}
                </dd>
              </>
            )}
            <dt className="text-muted">Reports stored</dt>
            <dd className="tabular text-right">{meta.reports_total.toLocaleString()}</dd>
            <dt className="text-muted">Trains with live reports</dt>
            <dd className="tabular text-right">{meta.live_trains}</dd>
            <dt className="text-muted">Timetable</dt>
            <dd className="tabular text-right">
              {meta.trains.toLocaleString()} trains · {meta.stations} stations
            </dd>
            <dt className="text-muted">Report checks</dt>
            <dd className="text-right">{meta.strict_checks ? "Strict" : "Demo (lenient)"}</dd>
            <dt className="text-muted">Live running data</dt>
            <dd className="text-right">
              {meta.railradar?.enabled
                ? `RailRadar · ${meta.railradar.remaining_at_railradar ?? "?"} calls left this month`
                : "Timetable + your delay reports"}
            </dd>
          </dl>
          {meta.railradar?.last_error && <p className="mt-2 text-xs text-red-700">RailRadar: {meta.railradar.last_error}</p>}
          <p className="mt-3 text-xs text-muted">{meta.data_credit}</p>
        </section>
      )}

      <section className="rounded-2xl bg-card p-4 text-sm ring-1 ring-line">
        <h2 className="font-semibold">Demo tools</h2>
        <p className="mt-1 text-muted">Clear live reports so predictions go back to their usual levels.</p>
        <button
          onClick={async () => {
            await api.resetLive();
            setMsg("Live reports cleared.");
          }}
          className="mt-2 rounded-lg px-3 py-2 font-semibold ring-1 ring-line"
        >
          Reset live reports
        </button>
        {msg && <span className="ml-3 text-muted">{msg}</span>}
        <p className="mt-3 font-mono text-[11px] text-muted">device {device}</p>
      </section>
    </main>
  );
}

function Stat({ value, label, hint }: { value: number; label: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-card px-2 py-3 ring-1 ring-line">
      <div className="tabular text-2xl font-bold">{value}</div>
      <div className="text-xs leading-tight">{label}</div>
      {hint && <div className="mt-0.5 text-[11px] leading-tight text-muted">{hint}</div>}
    </div>
  );
}
