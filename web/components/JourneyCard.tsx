"use client";

import type { Journey, Trip } from "@/lib/api";
import { ampm, to12h } from "@/lib/levels";
import { CrowdBadge, LineTag, LiveNote, SectionBar } from "./Crowd";

/** A trip that needs one change, e.g. Andheri to Thane via Dadar. */
export default function JourneyCard({ journey, onReport }: { journey: Journey; onReport: (t: Trip) => void }) {
  const [a, b] = journey.legs;
  return (
    <article className="rounded-2xl bg-card px-4 pt-3.5 pb-3 ring-1 ring-line">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="tabular text-[26px] leading-none font-bold tracking-tight">
            {to12h(journey.depart)}
            <span className="ml-0.5 text-xs font-semibold text-muted">{ampm(journey.depart)}</span>
            <span className="mx-1.5 text-base font-normal text-muted">→</span>
            <span className="text-lg">{to12h(journey.arrive)}</span>
          </div>
          <div className="mt-1.5 text-[13px] text-muted">
            {journey.duration} min · 1 change at <b className="text-ink">{journey.change_at}</b>
          </div>
        </div>
        <CrowdBadge level={journey.level} />
      </div>
      <ol className="mt-3 space-y-2">
        <Leg trip={a} onReport={onReport} />
        <li className="pl-3 text-xs text-muted">
          {journey.walk_min > 0 ? `Walk ${journey.walk_min} min to the other platforms, then ` : ""}
          wait {journey.wait_min} min
          {journey.connection_at_risk && (
            <span className="ml-1 font-semibold text-[#b3261e]">· tight: the first train is running late</span>
          )}
        </li>
        <Leg trip={b} onReport={onReport} />
      </ol>
    </article>
  );
}

function Leg({ trip, onReport }: { trip: Trip; onReport: (t: Trip) => void }) {
  const t = trip.train;
  return (
    <li className="rounded-xl bg-paper p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2 text-sm">
        <span className="min-w-0 truncate">
          <b className="tabular">{to12h(trip.depart)}</b> {trip.from} → {trip.to}
          {trip.live && (
            <span className="ml-1 text-xs">
              <LiveNote live={trip.live} />
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <span className={`rounded px-1 font-mono text-[11px] font-semibold ${t.kind === "fast" ? "bg-ink text-white" : "ring-1 ring-ink"}`}>
            {t.kind === "fast" ? "F" : "S"}
          </span>
          <LineTag line={t.line} short={t.line_short} />
        </span>
      </div>
      <SectionBar prediction={trip.prediction} />
      <button onClick={() => onReport(trip)} className="mt-2 text-xs font-semibold text-signal">
        Report crowd on this train
      </button>
    </li>
  );
}
