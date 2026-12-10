"use client";

import type { Trip } from "@/lib/api";
import { ampm, to12h, whole } from "@/lib/levels";
import { useT } from "@/lib/i18n";
import { CoachMap, CrowdBadge, JourneyStrip, LineTag, LiveNote, SectionBar } from "./Crowd";
import { AccuracyNote, ExitTip, FareLine, SeatLine } from "./Extras";

const CONFIDENCE_TEXT = {
  live: "Live from commuter reports",
  "some reports": "Based on a few reports",
  estimate: "Estimate from past trips",
};

export default function TripCard({
  trip,
  open,
  flash,
  highlight,
  isUsual,
  onToggle,
  onReport,
  onUsual,
}: {
  trip: Trip;
  open: boolean;
  flash: boolean;
  highlight: boolean;
  isUsual: boolean;
  onToggle: () => void;
  onReport: () => void;
  onUsual: () => void;
}) {
  const { t: tr } = useT();
  const t = trip.train;
  const late = !!trip.live && Math.abs(trip.live.delay_min) >= 2;
  const platform = trip.live?.platform ?? trip.platform;
  const p = trip.prediction;
  return (
    <article
      id={`trip-${t.id}`}
      className={`rounded-2xl bg-card ${flash ? "flash" : ""} ${highlight ? "ring-2 ring-ink" : "ring-1 ring-line"}`}
    >
      <button onClick={onToggle} className="block w-full px-4 pt-3.5 pb-3 text-left" aria-expanded={open}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="tabular text-[26px] leading-none font-bold tracking-tight">
                {to12h(late ? trip.live!.expected : trip.depart)}
                <span className="ml-0.5 text-xs font-semibold text-muted">{ampm(late ? trip.live!.expected : trip.depart)}</span>
              </span>
              {late && <s className="tabular text-xs text-muted">{to12h(trip.depart)}</s>}
              <Indicator kind={t.kind} coaches={t.coaches} dest={t.destination_code} ac={t.ac} />
              <LineTag line={t.line} short={t.line_short} />
            </div>
            <div className="mt-1.5 truncate text-[13px] text-muted">
              {trip.live && (
                <>
                  <LiveNote live={trip.live} /> ·{" "}
                </>
              )}
              {t.origin === trip.from ? "starts here" : `from ${t.origin}`}
              {platform ? ` · Pf ${platform}` : ""} · {trip.duration} min · arrives {to12h(trip.arrive)}
              {t.ladies_special ? " · Ladies special" : ""}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <CrowdBadge level={p.overall} />
            {p.reports > 0 && (
              <span className="text-[11px] font-medium text-signal">
                {p.reports} live report{p.reports > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
        <div className="mt-3">
          <SectionBar prediction={p} />
        </div>
        {trip.disruptions?.length > 0 && (
          <div className="mt-2 rounded-lg bg-[#fff4d6] px-2.5 py-1.5 text-xs">
            <b>Alert:</b> {trip.disruptions[0].message}
          </div>
        )}
      </button>

      {open && (
        <div className="space-y-4 border-t border-line px-4 pt-3.5 pb-4">
          <div className="space-y-2">
            <SeatLine trip={trip} />
            <ExitTip tip={trip.exit_tip} station={trip.to} />
          </div>
          <CoachMap coaches={trip.coach_map} towards={t.destination} />
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            {(["general", "ladies", "first"] as const).map((c) => (
              <div key={c} className="rounded-lg bg-paper py-2">
                <div className="text-muted capitalize">{c === "first" ? "First class" : c}</div>
                <div className="tabular font-semibold">
                  {whole(p.sections[p.best_section][c])}
                  <span className="font-normal text-muted"> in the {p.best_section}</span>
                </div>
              </div>
            ))}
          </div>
          <JourneyStrip trip={trip} />
          <div className="text-xs text-muted">
            {CONFIDENCE_TEXT[p.confidence]}
            {p.reports > 0 && ` · usually ${whole(p.baseline_overall)}`}
            {p.source === "model" ? " · ML baseline" : " · rule baseline"}
          </div>
          <AccuracyNote trainId={t.id} />
          <FareLine trip={trip} />
          <div className="flex gap-2">
            <button onClick={onReport} className="flex-1 rounded-xl bg-ink py-3 font-semibold text-white active:scale-[0.99]">
              {tr("reportCrowd")}
            </button>
            <button
              onClick={onUsual}
              className={`rounded-xl px-4 py-3 text-sm font-semibold ring-1 ${isUsual ? "bg-board ring-board" : "ring-line"}`}
              aria-pressed={isUsual}
            >
              {isUsual ? `${tr("myUsual")} ✓` : tr("setUsual")}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

/** Mimics the platform indicator: destination, fast/slow, car count. */
function Indicator({ kind, coaches, dest, ac }: { kind: string; coaches: number; dest: string; ac: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tracking-wide">
      <span className="truncate">{dest}</span>
      <span className={`rounded px-1 ${kind === "fast" ? "bg-ink text-white" : "ring-1 ring-ink"}`}>{kind === "fast" ? "F" : "S"}</span>
      <span className="text-muted">{coaches}</span>
      {ac && <span className="rounded bg-signal px-1 text-white">AC</span>}
    </span>
  );
}
