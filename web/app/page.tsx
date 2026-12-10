"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReportSheet from "@/components/ReportSheet";
import JourneyCard from "@/components/JourneyCard";
import TripCard from "@/components/TripCard";
import { BestTimes, CommuteBar, DisruptionBanner } from "@/components/Extras";
import { api, type Disruption, type Journey, type LiveResponse, type ReportResult, type Station, type SuggestResponse, type Trip } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { deviceId, getUsual, notify, setUsual, type UsualTrain } from "@/lib/device";
import { LINE_COLOR, nowHHMM, to12h, whole } from "@/lib/levels";
import { useLiveEvents, type LiveEvent } from "@/lib/useLiveEvents";

type Mode = "leave" | "arrive";
type Kind = "all" | "fast" | "slow";

interface Search {
  from: string;
  to: string;
  time: string;
  mode: Mode;
  kind: Kind;
  rain: boolean | null; // null = use live weather
}

const DEFAULT: Search = { from: "Andheri", to: "Churchgate", time: "", mode: "leave", kind: "all", rain: null };

export default function Home() {
  const [stations, setStations] = useState<Station[]>([]);
  const [search, setSearch] = useState<Search>(DEFAULT);
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [suggestion, setSuggestion] = useState<SuggestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [reporting, setReporting] = useState<Trip | null>(null);
  const [flash, setFlash] = useState<Set<number>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [usual, setUsualState] = useState<UsualTrain | null>(null);
  const [usualLive, setUsualLive] = useState<LiveResponse | null>(null);
  const [rainAuto, setRainAuto] = useState(false);
  const [alerts, setAlerts] = useState<Disruption[]>([]);
  const [cancelled, setCancelled] = useState(0);
  const { t } = useT();
  const searchRef = useRef(search);
  searchRef.current = search;

  // Restore the last search, default the time to now.
  useEffect(() => {
    const saved = localStorage.getItem("last_search");
    const s = saved ? { ...DEFAULT, ...JSON.parse(saved), rain: null } : DEFAULT;
    setSearch({ ...s, time: nowHHMM() });
    setUsualState(getUsual());
    // Home-screen shortcut: open the report sheet for your usual train straight away.
    const params = new URLSearchParams(window.location.search);
    const u = getUsual();
    if (params.get("report") === "usual" && u) {
      api
        .live(u.trainId, u.stationId)
        .then((live) =>
          setReporting({ train: live.train, station_id: u.stationId, depart: live.depart, from: live.station } as Trip),
        )
        .catch(() => {});
    }
    api.stations().then(setStations).catch(() => setError("Can't reach the server. Is the API running?"));
    const onUsual = () => setUsualState(getUsual());
    window.addEventListener("usual-changed", onUsual);
    return () => window.removeEventListener("usual-changed", onUsual);
  }, []);

  const load = useCallback(async (quiet = false) => {
    const s = searchRef.current;
    if (!s.from || !s.to || !s.time) return;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      if (s.mode === "arrive") {
        const sug = await api.suggest({ from: s.from, to: s.to, arrive_by: s.time, rain: s.rain ?? undefined });
        setSuggestion(sug);
        setTrips(sug.options.filter((o) => s.kind === "all" || o.train.kind === s.kind));
        setJourneys([]);
        setAlerts([]);
        setCancelled(0);
      } else {
        const [res, sug] = await Promise.all([
          api.trips({ from: s.from, to: s.to, time: s.time, rain: s.rain ?? undefined, kind: s.kind, limit: 10 }),
          api.suggest({ from: s.from, to: s.to, time: s.time, rain: s.rain ?? undefined }).catch(() => null),
        ]);
        setTrips(res.trips);
        setJourneys(res.journeys ?? []);
        setRainAuto(res.rain_auto);
        setAlerts(res.disruptions ?? []);
        setCancelled(res.cancelled ?? 0);
        setSuggestion(sug);
      }
      localStorage.setItem("last_search", JSON.stringify({ ...s, time: undefined }));
    } catch (e) {
      setError((e as Error).message);
      setTrips([]);
      setJourneys([]);
      setSuggestion(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadUsual = useCallback(async () => {
    const u = getUsual();
    if (!u) return setUsualLive(null);
    try {
      const live = await api.live(u.trainId, u.stationId);
      setUsualLive(live);
      if (live.unusual && live.message) {
        const key = `notified-${u.trainId}-${new Date().toDateString()}`;
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, "1");
          notify("Your usual train", live.message);
        }
      }
    } catch {
      setUsualLive(null);
    }
  }, []);

  useEffect(() => {
    if (!search.time) return;
    const timer = setTimeout(() => load(), 250);
    return () => clearTimeout(timer);
  }, [search.from, search.to, search.mode, search.kind, search.rain, search.time, load]);

  useEffect(() => {
    loadUsual();
  }, [usual, loadUsual]);

  // Live updates: someone reported a train that's on screen, so refresh and flash it.
  const tripsRef = useRef<Trip[]>([]);
  tripsRef.current = [...(trips ?? []), ...journeys.flatMap((j) => j.legs)];
  useLiveEvents(
    (e: LiveEvent) => {
      if (e.type === "reset") {
        load(true);
        loadUsual();
        return;
      }
      if (e.train_id && tripsRef.current?.some((t) => t.train.id === e.train_id)) {
        load(true);
        setFlash(new Set([e.train_id]));
        setTimeout(() => setFlash(new Set()), 1700);
      }
      if (e.train_id && e.train_id === getUsual()?.trainId) loadUsual();
    },
    () => {
      load(true);
      loadUsual();
    },
  );

  function update(patch: Partial<Search>) {
    setSearch((s) => ({ ...s, ...patch }));
  }

  async function onReported(r: ReportResult) {
    setReporting(null);
    const level = r.prediction ? whole(r.prediction.overall) : "?";
    const extra = r.notes?.length ? ` ${r.notes[0]}` : "";
    const st = await api.stats(deviceId()).catch(() => null);
    const streak = st && st.streak_days >= 2 ? ` ${st.streak_days}-day streak.` : "";
    setToast(`Thanks. This train is now level ${level}.${streak}${extra}`);
    setTimeout(() => setToast(null), 4500);
    load(true);
  }

  function toggleUsual(trip: Trip) {
    if (usual?.trainId === trip.train.id) setUsual(null);
    else {
      setUsual({
        trainId: trip.train.id,
        stationId: trip.station_id,
        label: `${to12h(trip.depart)} ${trip.train.destination} ${trip.train.kind} from ${trip.from}`,
      });
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    }
  }

  const bestId = suggestion && suggestion.best.train.id !== suggestion.default.train.id ? suggestion.best.train.id : null;

  return (
    <main className="px-4 pt-[calc(1rem+env(safe-area-inset-top))]">
      <header className="mb-4 flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">RailEase</h1>
          <p className="text-sm text-muted">{t("tagline")}</p>
        </div>
        <span className="rounded bg-board px-2 py-1 font-mono text-[11px] font-bold">MUMBAI LOCALS</span>
      </header>

      {usual && usualLive && (
        <section
          className={`mb-3 rounded-2xl px-4 py-3 ${usualLive.unusual ? "bg-[#fbe5d9] ring-1 ring-[#d4571a]" : "bg-card ring-1 ring-line"}`}
        >
          <div className="text-xs text-muted">Your usual train</div>
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold">{usual.label}</div>
            <span className="tabular text-sm font-semibold">Level {whole(usualLive.prediction.overall)}</span>
          </div>
          {usualLive.unusual ? (
            <p className="mt-1 text-sm">{usualLive.message}</p>
          ) : (
            <p className="mt-0.5 text-xs text-muted">
              Normal today · best in the {usualLive.prediction.best_section}
            </p>
          )}
        </section>
      )}

      <section className="rounded-2xl bg-card p-3 ring-1 ring-line">
        <div className="relative grid gap-1.5">
          <StationSelect label={t("from")} value={search.from} stations={stations} onChange={(v) => update({ from: v })} />
          <StationSelect label={t("to")} value={search.to} stations={stations} onChange={(v) => update({ to: v })} />
          <button
            onClick={() => update({ from: search.to, to: search.from })}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-card p-2 ring-1 ring-line"
            aria-label="Swap stations"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />
            </svg>
          </button>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="grid grid-cols-2 rounded-lg bg-paper p-1 text-sm">
            {(["leave", "arrive"] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => update({ mode: m })}
                className={`rounded-md px-2.5 py-1.5 ${search.mode === m ? "bg-card font-semibold shadow-sm" : "text-muted"}`}
              >
                {m === "leave" ? t("leaveAt") : t("arriveBy")}
              </button>
            ))}
          </div>
          <input
            type="time"
            value={search.time}
            onChange={(e) => update({ time: e.target.value })}
            className="tabular min-w-0 flex-1 rounded-lg bg-paper px-3 py-2 font-semibold"
            aria-label="Time"
          />
          <button onClick={() => update({ time: nowHHMM() })} className="rounded-lg px-2 py-2 text-sm text-signal">
            {t("now")}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-sm">
          {(["all", "fast", "slow"] as Kind[]).map((k) => (
            <Chip key={k} on={search.kind === k} onClick={() => update({ kind: k })}>
              {k === "all" ? t("allTrains") : k === "fast" ? t("fast") : t("slow")}
            </Chip>
          ))}
          <Chip
            on={search.rain ?? rainAuto}
            onClick={() => update({ rain: search.rain === null ? !rainAuto : null })}
          >
            {search.rain === null
              ? `${t("raining")}${rainAuto ? " ✓" : "?"} · ${t("auto")}`
              : `${t("raining")}${search.rain ? " ✓" : "?"}`}
          </Chip>
        </div>
      </section>

      <CommuteBar
        from={search.from}
        to={search.to}
        time={search.time}
        onPick={(c) => update({ from: c.from, to: c.to, time: c.time, mode: "leave" })}
      />

      {alerts.length > 0 && (
        <div className="mt-3">
          <DisruptionBanner items={alerts} />
        </div>
      )}
      {cancelled > 0 && (
        <p className="mt-3 rounded-xl bg-card px-4 py-2.5 text-sm text-muted ring-1 ring-line">
          {cancelled} cancelled train{cancelled > 1 ? "s" : ""} hidden (live data from RailRadar).
        </p>
      )}

      {suggestion && (
        <button
          onClick={() => {
            setOpen(suggestion.best.train.id);
            document.getElementById(`trip-${suggestion.best.train.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
          className="mt-3 block w-full rounded-2xl bg-ink px-4 py-3 text-left text-white"
        >
          <div className="text-xs font-semibold text-board">{t("bestTime")}</div>
          <div className="mt-0.5 text-[15px] leading-snug">{suggestion.message}</div>
        </button>
      )}

      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <section className="mt-3 space-y-2.5" aria-busy={loading}>
        {loading && !trips && <SkeletonList />}
        {trips?.length === 0 && journeys.length === 0 && !error && !loading && (
          <p className="py-8 text-center text-muted">No trains in that window.</p>
        )}
        {journeys.length > 0 && (
          <>
            <p className="px-1 pt-1 text-sm text-muted">
              {trips?.length ? "Or change trains:" : "No single train goes there. With one change:"}
            </p>
            {journeys.map((j) => (
              <JourneyCard key={j.legs[0].train.id + "-" + j.legs[1].train.id} journey={j} onReport={setReporting} />
            ))}
          </>
        )}
        {trips?.map((t) => (
          <TripCard
            key={t.train.id}
            trip={t}
            open={open === t.train.id}
            flash={flash.has(t.train.id)}
            highlight={bestId === t.train.id}
            isUsual={usual?.trainId === t.train.id}
            onToggle={() => setOpen(open === t.train.id ? null : t.train.id)}
            onReport={() => setReporting(t)}
            onUsual={() => toggleUsual(t)}
          />
        ))}
      </section>

      {search.from && search.to && search.from !== search.to && (
        <div className="mt-3">
          <BestTimes from={search.from} to={search.to} />
        </div>
      )}

      {reporting && (
        <ReportSheet trip={reporting} rain={search.rain ?? rainAuto} onClose={() => setReporting(null)} onDone={onReported} />
      )}
      {toast && (
        <div className="fixed inset-x-4 bottom-20 z-50 mx-auto max-w-md rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-lg" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}

function StationSelect({
  label,
  value,
  stations,
  onChange,
}: {
  label: string;
  value: string;
  stations: Station[];
  onChange: (v: string) => void;
}) {
  const groups = new Map<string, Station[]>();
  for (const s of stations) groups.set(s.line, [...(groups.get(s.line) ?? []), s]);
  const current = stations.find((s) => s.name === value);
  return (
    <label className="flex items-center gap-3 rounded-lg bg-paper px-3 py-2">
      <span className="w-10 text-xs text-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 appearance-none bg-transparent pr-10 font-semibold outline-none"
      >
        {stations.length === 0 && <option>{value}</option>}
        {[...groups.entries()].map(([line, list]) => (
          <optgroup key={line} label={`${line} line`}>
            {list.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {current && (
        <span className="mr-8 flex gap-0.5">
          {current.lines.map((l) => (
            <span key={l} className="h-2 w-2 rounded-full" style={{ background: LINE_COLOR[l] }} title={l} />
          ))}
        </span>
      )}
    </label>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-3 py-1 ${on ? "bg-ink text-white" : "bg-paper text-muted"}`}
      aria-pressed={on}
    >
      {children}
    </button>
  );
}

function SkeletonList() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[118px] animate-pulse rounded-2xl bg-card ring-1 ring-line" />
      ))}
    </>
  );
}
