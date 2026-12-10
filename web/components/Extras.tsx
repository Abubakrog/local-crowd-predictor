"use client";

import { useEffect, useState } from "react";
import { api, type Accuracy, type Disruption, type Pattern, type TipSummary, type Trip } from "@/lib/api";
import { addCommute, getCommutes, type Commute } from "@/lib/commutes";
import { useT } from "@/lib/i18n";
import { levelColor, levelTint, to12h, whole } from "@/lib/levels";

const KIND_LABEL: Record<Disruption["kind"], string> = {
  block: "Mega block",
  cancellation: "Cancellations",
  waterlogging: "Waterlogging",
  other: "Service alert",
};

/** Mega blocks and other alerts on the lines you're travelling. */
export function DisruptionBanner({ items }: { items: Disruption[] }) {
  if (!items.length) return null;
  return (
    <div className="space-y-2">
      {items.map((d) => (
        <div key={d.id} className="rounded-2xl bg-[#fff4d6] px-4 py-3 text-sm ring-1 ring-[#e9c46a]" role="alert">
          <div className="flex items-center justify-between gap-2">
            <b>
              {KIND_LABEL[d.kind]} · {d.line}
              {d.from_station && d.to_station ? `, ${d.from_station} to ${d.to_station}` : ""}
            </b>
          </div>
          <p className="mt-0.5">{d.message}</p>
          <p className="mt-1 text-xs text-muted">
            {d.starts_at} to {d.ends_at}
            {d.source_url && (
              <>
                {" · "}
                <a href={d.source_url} target="_blank" rel="noreferrer" className="underline">
                  Official notice
                </a>
              </>
            )}
          </p>
        </div>
      ))}
    </div>
  );
}

/** Where seats usually free up on this trip. */
export function SeatLine({ trip }: { trip: Trip }) {
  const { t } = useT();
  const s = trip.seat;
  if (!s) return null;
  const text =
    s.when === "boarding" ? t("seatBoarding") : s.when === "after" ? t("seatAt", { s: s.station ?? "" }) : t("seatNone");
  return (
    <div className="flex items-center gap-2 text-sm">
      <SeatIcon />
      <span>
        {text}
        {s.when === "after" && s.after_min ? <span className="text-muted"> · {s.after_min} min in</span> : null}
        {s.when !== "none" && <span className="text-muted"> · try the {trip.prediction.best_section}</span>}
      </span>
    </div>
  );
}

/** Distance, fare (once official slabs are configured) and a link to book on UTS. */
export function FareLine({ trip }: { trip: Trip }) {
  const f = trip.fare;
  if (!f) return null;
  const fares = [
    f.second != null && `₹${f.second} second`,
    f.first != null && `₹${f.first} first`,
    f.ac != null && `₹${f.ac} AC`,
  ].filter(Boolean);
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted">
        {f.km != null ? `About ${f.km} km` : "Distance unknown"}
        {fares.length ? ` · ${fares.join(" · ")}` : " · see UTS for the fare"}
      </span>
      <a href={f.uts_url} target="_blank" rel="noreferrer" className="shrink-0 font-semibold text-signal">
        Book on UTS →
      </a>
    </div>
  );
}

const PART: Record<string, string> = { front: "front", middle: "middle", back: "back" };

/** Commuters' answer to "which part of the train is nearest the exit at your stop?" */
export function ExitTip({ tip, station }: { tip: TipSummary | null; station: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <ExitIcon />
      {tip ? (
        <span>
          For the quickest exit at {station}, ride in the <b>{PART[tip.value]}</b>
          <span className="text-muted">
            {" "}
            · {tip.total === 1 ? "1 commuter says so" : `${tip.votes} of ${tip.total} commuters say so`}
          </span>
        </span>
      ) : (
        <span className="text-muted">
          No exit tip for {station} yet. Add one on the Live tab.
        </span>
      )}
    </div>
  );
}

/** What we expected on the last reported day vs what commuters said. */
export function AccuracyNote({ trainId }: { trainId: number }) {
  const [a, setA] = useState<Accuracy | null>(null);
  useEffect(() => {
    api.accuracy(trainId).then(setA).catch(() => setA(null));
  }, [trainId]);
  if (!a?.date || !a.verdict) return null;
  const verdict = a.verdict;
  return (
    <div className="text-xs text-muted">
      Last checked {a.day}: we expected {a.expected_level}, {a.reports} commuters reported {a.reported_level}.{" "}
      <span className={verdict === "spot on" ? "font-semibold text-[#1f8a4c]" : "font-semibold text-ink"}>
        {verdict === "spot on" ? "Spot on." : `${verdict[0].toUpperCase()}${verdict.slice(1)}.`}
      </span>
    </div>
  );
}

/** Day-by-hour grid of the usual crowd when boarding, for this station pair. */
export function BestTimes({ from, to }: { from: string; to: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [p, setP] = useState<Pattern | null>(null);
  useEffect(() => {
    setP(null);
    if (open) api.pattern(from, to).then(setP).catch(() => setP(null));
  }, [open, from, to]);
  return (
    <section className="rounded-2xl bg-card ring-1 ring-line">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-4 py-3 text-left" aria-expanded={open}>
        <span className="font-semibold">{t("bestTimes")}</span>
        <span className="text-sm text-muted">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="border-t border-line px-4 pt-3 pb-4">
          {!p ? (
            <div className="h-24 animate-pulse rounded-lg bg-paper" />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="tabular text-[10px]">
                  <thead>
                    <tr>
                      <th />
                      {p.hours.map((h) => (
                        <th key={h} className="w-5 pb-1 font-normal text-muted">
                          {h % 12 || 12}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {p.rows.map((r) => (
                      <tr key={r.label}>
                        <td className="pr-2 text-xs whitespace-nowrap text-muted">{r.label}</td>
                        {r.levels.map((lv, i) => (
                          <td key={i} className="p-[1px]">
                            <div
                              className="flex h-5 w-5 items-center justify-center rounded-[3px] font-semibold"
                              style={lv == null ? { background: "#eee" } : { background: levelTint(lv), color: levelColor(lv) }}
                              title={lv == null ? "No direct trains" : `Around ${p.hours[i]}:00, usually level ${whole(lv)}`}
                            >
                              {lv == null ? "" : whole(lv)}
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">
                Usual level when you board, by departure hour (5 am to 11 pm). {p.tip ? `${p.tip}.` : ""}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** One tap to run a saved trip; a button to save the current one. */
export function CommuteBar({
  from,
  to,
  time,
  onPick,
}: {
  from: string;
  to: string;
  time: string;
  onPick: (c: Commute) => void;
}) {
  const { t } = useT();
  const [list, setList] = useState<Commute[]>([]);
  useEffect(() => {
    const sync = () => setList(getCommutes());
    sync();
    window.addEventListener("commutes-changed", sync);
    return () => window.removeEventListener("commutes-changed", sync);
  }, []);
  const saved = list.some((c) => c.from === from && c.to === to);
  return (
    <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 text-sm">
      {list.map((c) => (
        <button
          key={c.id}
          onClick={() => onPick(c)}
          className={`shrink-0 rounded-full px-3 py-1.5 ring-1 ${c.from === from && c.to === to ? "bg-ink text-white ring-ink" : "bg-card ring-line"}`}
        >
          <b>{c.name}</b> <span className="opacity-70">{to12h(c.time)}</span>
        </button>
      ))}
      {!saved && from && to && (
        <button
          onClick={() => {
            const name = window.prompt("Name this trip, for example Home to office", `${from} to ${to}`);
            if (name) addCommute({ name: name.slice(0, 30), from, to, time: time || "09:00" });
          }}
          className="shrink-0 rounded-full px-3 py-1.5 text-muted ring-1 ring-line ring-dashed"
        >
          + {t("saveTrip")}
        </button>
      )}
    </div>
  );
}

function SeatIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="shrink-0 text-muted">
      <path d="M6 4v9a2 2 0 0 0 2 2h8M6 13h10a2 2 0 0 1 2 2v5M8 15v5" />
    </svg>
  );
}

function ExitIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted">
      <path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9" />
    </svg>
  );
}
