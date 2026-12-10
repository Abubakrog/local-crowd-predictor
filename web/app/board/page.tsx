"use client";

import { useCallback, useEffect, useState } from "react";
import { LineTag } from "@/components/Crowd";
import { DisruptionBanner } from "@/components/Extras";
import ReportSheet from "@/components/ReportSheet";
import StationTips from "@/components/StationTips";
import { api, type Board, type BoardRow, type Station, type Trip } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { levelColor, levelTint, to12h, whole } from "@/lib/levels";
import { useLiveEvents } from "@/lib/useLiveEvents";

const SOURCE_TEXT = {
  timetable: "Times from the official timetable. Delays appear when commuters report them.",
  railradar: "Live running times and platforms from RailRadar (passengers' GPS). Trains it doesn't cover use the timetable.",
};

/** Like the platform indicator, plus where each train is and how full it is. */
export default function BoardPage() {
  const [stations, setStations] = useState<Station[]>([]);
  const [station, setStation] = useState("Andheri");
  const [line, setLine] = useState<string | undefined>();
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<BoardRow | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setStation(localStorage.getItem("board_station") ?? "Andheri");
    api.stations().then(setStations).catch(() => setError("Can't reach the server. Is the API running?"));
  }, []);

  const load = useCallback(async () => {
    try {
      setBoard(await api.board(station, line));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [station, line]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  useLiveEvents(
    (e) => {
      if (e.type === "reset" || board?.rows.some((r) => r.train.id === e.train_id)) load();
    },
    load,
  );

  const lines = stations.find((s) => s.name === station)?.lines ?? [];
  const groups = new Map<string, Station[]>();
  for (const s of stations) groups.set(s.line, [...(groups.get(s.line) ?? []), s]);

  return (
    <main className="px-4 pt-[calc(1rem+env(safe-area-inset-top))]">
      <h1 className="text-2xl font-bold tracking-tight">Live board</h1>
      <p className="mb-3 text-sm text-muted">Trains due, at the platform and just gone.</p>

      <div className="mb-2 flex items-center gap-2 rounded-2xl bg-card p-2 ring-1 ring-line">
        <select
          value={station}
          onChange={(e) => {
            setStation(e.target.value);
            setLine(undefined);
            localStorage.setItem("board_station", e.target.value);
          }}
          className="min-w-0 flex-1 rounded-lg bg-paper px-3 py-2 font-semibold"
          aria-label="Station"
        >
          {[...groups.entries()].map(([l, list]) => (
            <optgroup key={l} label={`${l} line`}>
              {list.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="tabular px-2 font-mono text-sm font-bold">{board?.now ? to12h(board.now) : "--:--"}</span>
      </div>
      {lines.length > 1 && (
        <div className="mb-2 flex gap-1.5 text-sm">
          {[undefined, ...lines].map((l) => (
            <button
              key={l ?? "all"}
              onClick={() => setLine(l)}
              className={`rounded-full px-3 py-1 ${line === l ? "bg-ink text-white" : "bg-card text-muted ring-1 ring-line"}`}
            >
              {l ?? "All lines"}
            </button>
          ))}
        </div>
      )}

      {board && board.disruptions?.length > 0 && (
        <div className="mb-2">
          <DisruptionBanner items={board.disruptions} />
        </div>
      )}
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {!board && !error && <div className="h-96 animate-pulse rounded-2xl bg-card ring-1 ring-line" />}

      {board && (
        <section className="divide-y divide-line overflow-hidden rounded-2xl bg-card ring-1 ring-line">
          {board.rows.length === 0 && <p className="p-6 text-center text-muted">No trains in the next hour.</p>}
          {board.rows.map((r) => (
            <Row
              key={`${r.train.id ?? r.train.number}-${r.scheduled}`}
              row={r}
              onReport={r.train.id === null ? undefined : () => setReporting(r)}
            />
          ))}
        </section>
      )}
      {board && <p className="mt-2 text-xs text-muted">{SOURCE_TEXT[board.live_source]}</p>}
      <StationTips station={board?.station ?? station} />

      {reporting && (
        <ReportSheet
          trip={{
            train: { ...reporting.train, id: reporting.train.id ?? 0 },
            depart: reporting.scheduled,
            from: board?.station ?? station,
            station_id: reporting.station_id,
          } as Trip}
          rain={false}
          onClose={() => setReporting(null)}
          onDone={(res) => {
            setReporting(null);
            setToast(`Thanks! This train is now level ${res.prediction ? whole(res.prediction.overall) : "?"}.`);
            setTimeout(() => setToast(null), 3500);
            load();
          }}
        />
      )}
      {toast && (
        <div className="fixed inset-x-4 bottom-20 z-50 mx-auto max-w-md rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-lg" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}

function Row({ row, onReport }: { row: BoardRow; onReport?: () => void }) {
  const { level: levelLabel } = useT();
  const t = row.train;
  const n = row.crowd === null ? null : whole(row.crowd);
  const gone = row.minutes_away < -1;
  const late = row.delay_min > 0;
  return (
    <button onClick={onReport} disabled={!onReport} className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${gone ? "opacity-55" : ""}`}>
      <div className="w-14 shrink-0 text-center">
        <div className="tabular text-lg leading-tight font-bold">{to12h(row.expected)}</div>
        {late && <div className="tabular text-[11px] text-muted line-through">{to12h(row.scheduled)}</div>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold">
          <span className="truncate">{t.destination_code}</span>
          <span className={`rounded px-1 ${t.kind === "fast" ? "bg-ink text-white" : "ring-1 ring-ink"}`}>
            {t.kind === "fast" ? "F" : "S"}
          </span>
          <span className="text-muted">{t.coaches}</span>
          {t.ac && <span className="rounded bg-signal px-1 text-white">AC</span>}
          {t.line && <LineTag line={t.line} short={t.line_short} />}
          {row.source === "railradar" && (
            <span className="h-1.5 w-1.5 rounded-full bg-[#1f8a4c]" title="Live position from RailRadar" />
          )}
        </div>
        <div className={`text-[13px] ${row.minutes_away >= -1 && row.minutes_away <= 2 ? "font-semibold text-ink" : "text-muted"}`}>
          {row.status}
          {late && <span className="text-[#b4232a]"> · {row.delay_min} min late</span>}
          {row.platform && ` · Pf ${row.platform}`}
        </div>
        {row.where && <div className="truncate text-[11px] text-muted">{row.where}</div>}
      </div>
      {n === null ? (
        <div className="shrink-0 rounded-lg bg-paper px-2 py-1 text-center text-[10px] text-muted" title="Not in our timetable">
          no crowd
          <br />
          data
        </div>
      ) : (
        <div
          className="flex shrink-0 flex-col items-center rounded-lg px-2 py-1"
          style={{ background: levelTint(n), color: levelColor(n) }}
          title={`Crowd level ${n}: ${levelLabel(n)}`}
        >
          <span className="tabular text-base leading-none font-bold">{n}</span>
          <span className="text-[10px] font-semibold">{levelLabel(n)}</span>
        </div>
      )}
    </button>
  );
}
