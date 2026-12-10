"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type Positions } from "@/lib/api";
import { LINE_COLOR, levelColor, to12h, whole } from "@/lib/levels";
import { useT } from "@/lib/i18n";

const LINES = ["Western", "Central Main", "Harbour", "Trans-Harbour", "Port Line"];
const ROW = 30; // px per station
type Train = Positions["trains"][number];

/** Every train running on a line now, placed between stations from the timetable plus known delays. */
export default function MapPage() {
  const { level } = useT();
  const [line, setLine] = useState("Western");
  const [data, setData] = useState<Positions | null>(null);
  const [picked, setPicked] = useState<Train | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.positions(line));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [line]);

  useEffect(() => {
    setData(null);
    setPicked(null);
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  const height = data ? data.stations.length * ROW : 400;
  const pickedNow = picked && data?.trains.find((t) => t.id === picked.id);

  return (
    <main className="px-4 pt-[calc(1rem+env(safe-area-inset-top))]">
      <h1 className="text-2xl font-bold tracking-tight">Line map</h1>
      <p className="mb-3 text-sm text-muted">
        Trains running now{data ? ` · ${to12h(data.now)}` : ""}. Tap a dot for details.
      </p>
      <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 text-sm">
        {LINES.map((l) => (
          <button
            key={l}
            onClick={() => setLine(l)}
            className={`shrink-0 rounded-full px-3 py-1 ${line === l ? "text-white" : "bg-card text-muted ring-1 ring-line"}`}
            style={line === l ? { background: LINE_COLOR[l] } : undefined}
          >
            {l}
          </button>
        ))}
      </div>

      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      {pickedNow && (
        <div className="sticky top-2 z-10 mb-3 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-lg">
          <div className="flex items-center justify-between">
            <b className="font-mono">
              {pickedNow.destination_code} {pickedNow.kind === "fast" ? "F" : "S"}
              {pickedNow.ac ? " AC" : ""}
            </b>
            <button onClick={() => setPicked(null)} className="text-white/70" aria-label="Close">
              ✕
            </button>
          </div>
          <div className="mt-1 text-white/80">
            Between {pickedNow.at} and {pickedNow.next}
            {pickedNow.delay_min >= 2 ? ` · ${pickedNow.delay_min} min late` : " · on time"}
            {pickedNow.source !== "timetable" ? ` (${pickedNow.source === "railradar" ? "RailRadar" : "reported"})` : ""}
          </div>
          <div className="mt-1">
            Crowd {whole(pickedNow.crowd)} · {level(pickedNow.crowd)}
          </div>
        </div>
      )}

      {!data && !error && <div className="h-96 animate-pulse rounded-2xl bg-card ring-1 ring-line" />}

      {data && (
        <section className="rounded-2xl bg-card p-3 ring-1 ring-line">
          <div className="mb-2 grid grid-cols-[1fr_auto_1fr] text-center text-xs text-muted">
            <span>↓ Going away from the city</span>
            <span className="w-28" />
            <span>↑ Going to the city</span>
          </div>
          <div className="relative grid grid-cols-[1fr_auto_1fr]" style={{ height }}>
            <Lane trains={data.trains.filter((t) => t.direction === "down")} onPick={setPicked} picked={picked?.id} />
            <div className="relative w-28">
              <div className="absolute top-0 bottom-0 left-1/2 w-1 -translate-x-1/2 rounded" style={{ background: LINE_COLOR[line] }} />
              {data.stations.map((s, i) => (
                <div
                  key={s.code + i}
                  className="absolute inset-x-0 flex items-center justify-center"
                  style={{ top: i * ROW, height: ROW }}
                >
                  <span className="rounded bg-card px-1.5 text-center text-[11px] leading-tight ring-1 ring-line">{s.name}</span>
                </div>
              ))}
            </div>
            <Lane trains={data.trains.filter((t) => t.direction === "up")} onPick={setPicked} picked={picked?.id} />
          </div>
          <p className="mt-3 text-xs text-muted">
            {data.trains.length} trains. Positions come from the timetable, shifted by delays from RailRadar boards already
            loaded and from commuter reports. The number and colour are the crowd level; squares are fast trains.
          </p>
        </section>
      )}
    </main>
  );
}

function Lane({ trains, onPick, picked }: { trains: Train[]; onPick: (t: Train) => void; picked?: number }) {
  // Spread trains that sit at the same spot side by side.
  const slots = new Map<number, number>();
  return (
    <div className="relative">
      {trains.map((t) => {
        const key = Math.round(t.x * 2);
        const n = slots.get(key) ?? 0;
        slots.set(key, n + 1);
        return (
          <button
            key={t.id}
            onClick={() => onPick(t)}
            title={`${t.destination} ${t.kind}, crowd ${whole(t.crowd)}`}
            className={`absolute flex h-5 min-w-5 -translate-y-1/2 items-center justify-center ${t.kind === "fast" ? "rounded-[4px]" : "rounded-full"} px-1 font-mono text-[10px] font-bold text-white ${picked === t.id ? "ring-2 ring-ink ring-offset-1" : ""}`}
            style={{ top: t.x * ROW + ROW / 2, left: `${8 + (n % 4) * 24}%`, background: levelColor(t.crowd) }}
          >
            {whole(t.crowd)}
          </button>
        );
      })}
    </div>
  );
}
