"use client";

import { useEffect, useState } from "react";
import { api, type Heatmap } from "@/lib/api";
import { LINE_COLOR, levelColor, levelLabel, whole } from "@/lib/levels";

const LINES = ["Western", "Central Main", "Harbour", "Trans-Harbour", "Port Line"];
const CITY: Record<string, [string, string]> = {
  Western: ["To Churchgate", "From Churchgate"],
  "Central Main": ["To CSMT", "From CSMT"],
  Harbour: ["To CSMT", "From CSMT"],
  "Trans-Harbour": ["To Thane", "From Thane"],
  "Port Line": ["To Nerul/Belapur", "To Uran"],
};

export default function HeatmapPage() {
  const [line, setLine] = useState("Western");
  const [direction, setDirection] = useState<"up" | "down">("up");
  const [day, setDay] = useState<"weekday" | "weekend" | "holiday">("weekday");
  const [kind, setKind] = useState<"all" | "fast" | "slow">("all");
  const [data, setData] = useState<Heatmap | null>(null);
  const [picked, setPicked] = useState<{ station: string; hour: number; level: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    api.heatmap({ line, direction, day, kind }).then(setData).catch((e) => setError(e.message));
  }, [line, direction, day, kind]);

  const nowHour = new Date().getHours();

  return (
    <main className="px-4 pt-[calc(1rem+env(safe-area-inset-top))]">
      <h1 className="text-2xl font-bold tracking-tight">The whole line</h1>
      <p className="mb-3 text-sm text-muted">Typical crowd at every station, hour by hour. Tap a square.</p>

      <div className="mb-3 space-y-2">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
          {LINES.map((l) => (
            <button
              key={l}
              onClick={() => setLine(l)}
              className={`shrink-0 rounded-full px-3 py-1 text-sm ${line === l ? "font-semibold text-white" : "bg-card text-muted ring-1 ring-line"}`}
              style={line === l ? { background: LINE_COLOR[l] } : undefined}
            >
              {l}
            </button>
          ))}
        </div>
        <Toggle
          value={direction}
          onChange={setDirection}
          options={[
            ["up", CITY[line][0]],
            ["down", CITY[line][1]],
          ]}
        />
        <div className="flex gap-2">
          <Toggle
            value={day}
            onChange={setDay}
            options={[
              ["weekday", "Weekday"],
              ["weekend", "Weekend"],
              ["holiday", "Holiday"],
            ]}
          />
          <Toggle
            value={kind}
            onChange={setKind}
            options={[
              ["all", "All"],
              ["fast", "Fast"],
              ["slow", "Slow"],
            ]}
          />
        </div>
      </div>

      <div className="mb-2 h-10 rounded-xl bg-card px-3 py-2 text-sm ring-1 ring-line">
        {picked ? (
          <span>
            <b>{picked.station}</b> around {picked.hour}:00 → level {whole(picked.level)} ({levelLabel(picked.level)})
          </span>
        ) : (
          <span className="text-muted">Leaving from a station: read across to see when it eases off.</span>
        )}
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {!data && !error && <div className="h-[600px] animate-pulse rounded-2xl bg-card ring-1 ring-line" />}
      {data && (
        <div className="overflow-x-auto rounded-2xl bg-card p-2 ring-1 ring-line">
          <table className="border-separate border-spacing-[2px] text-[10px]">
            <thead>
              <tr>
                <th className="sticky left-0 bg-card" />
                {data.hours.map((h) => (
                  <th key={h} className={`tabular w-5 font-normal ${h === nowHour ? "font-bold text-ink" : "text-muted"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.code}>
                  <th className="sticky left-0 bg-card pr-1.5 text-right text-[11px] font-medium whitespace-nowrap">{r.station}</th>
                  {r.levels.map((l, i) => (
                    <td key={i} className="p-0">
                      {l === null ? (
                        <div className="h-5 w-5 rounded-[3px] bg-paper" />
                      ) : (
                        <button
                          className={`block h-5 w-5 rounded-[3px] ${picked?.station === r.station && picked.hour === data.hours[i] ? "ring-2 ring-ink" : ""}`}
                          style={{ background: levelColor(l), opacity: 0.35 + (whole(l) / 5) * 0.65 }}
                          onClick={() => setPicked({ station: r.station, hour: data.hours[i], level: l })}
                          aria-label={`${r.station} ${data.hours[i]}:00 level ${whole(l)}`}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Legend />
    </main>
  );
}

function Legend() {
  return (
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
      {[1, 2, 3, 4, 5].map((l) => (
        <span key={l} className="inline-flex items-center gap-1">
          <span className="h-3 w-3 rounded-sm" style={{ background: levelColor(l), opacity: 0.35 + (whole(l) / 5) * 0.65 }} />
          {l} {levelLabel(l)}
        </span>
      ))}
    </div>
  );
}

function Toggle<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <div className="inline-grid grid-flow-col rounded-lg bg-card p-1 text-sm ring-1 ring-line">
      {options.map(([v, l]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`rounded-md px-2.5 py-1 ${value === v ? "bg-ink font-semibold text-white" : "text-muted"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
