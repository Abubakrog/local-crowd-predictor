"use client";

import type { Coach, LiveInfo, Prediction, Section, Trip } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { LINE_COLOR, levelColor, levelTint, whole } from "@/lib/levels";

export function CrowdBadge({ level, size = "md" }: { level: number; size?: "sm" | "md" }) {
  const n = whole(level);
  const { level: label } = useT();
  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-sm"}`}
      style={{ background: levelTint(n), color: levelColor(n) }}
      title={`Crowd level ${n} of 5`}
    >
      <span className="tabular">{n}</span>
      <span>{label(n)}</span>
    </div>
  );
}

export function LineTag({ line, short }: { line: string; short: string }) {
  return (
    <span
      className="rounded px-1 font-mono text-[10px] font-bold text-white"
      style={{ background: LINE_COLOR[line] ?? "#444" }}
      title={`${line} line`}
    >
      {short}
    </span>
  );
}

const SECTION_NAME: Record<Section, string> = { front: "Front", middle: "Middle", back: "Back" };

/** Three blocks for the three parts of the train, in the order they pull into the platform. */
export function SectionBar({ prediction }: { prediction: Prediction }) {
  const secs: Section[] = ["front", "middle", "back"];
  const levels = secs.map((s) => whole(prediction.sections[s].level));
  const allSame = levels.every((l) => l === levels[0]);
  return (
    <div className="grid grid-cols-3 gap-1">
      {secs.map((s, i) => {
        const n = levels[i];
        const best = !allSame && prediction.best_section === s;
        return (
          <div key={s} className="relative overflow-hidden rounded-md" style={{ background: levelTint(n) }}>
            <div className="h-1" style={{ background: levelColor(n) }} />
            <div className="flex items-baseline justify-between px-2 py-1.5">
              <span className="text-xs text-muted">
                {SECTION_NAME[s]}
                {best && <span className="ml-1 font-semibold text-ink">· best</span>}
              </span>
              <span className="tabular text-sm font-semibold" style={{ color: levelColor(n) }}>
                {n}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const CLASS_MARK: Record<Coach["class"], string> = { general: "", ladies: "L", first: "F" };

/** The rake drawn coach by coach, front on the left, so you know where to stand on the platform. */
export function CoachMap({ coaches, towards }: { coaches: Coach[]; towards: string }) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-[11px] text-muted">
        <span>◀ Front (towards {towards})</span>
        <span>Back</span>
      </div>
      <div className="flex gap-[3px]">
        {coaches.map((c) => (
          <div
            key={c.n}
            className="flex h-9 flex-1 items-center justify-center rounded-[3px] text-[10px] font-bold text-white first:rounded-l-lg last:rounded-r-lg"
            style={{ background: levelColor(c.level) }}
            title={`Coach ${c.n} · ${c.class} · level ${whole(c.level)}`}
          >
            {CLASS_MARK[c.class]}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-3 text-[11px] text-muted">
        <span><b className="text-ink">L</b> Ladies</span>
        <span><b className="text-ink">F</b> First class</span>
        <span>Unmarked: general</span>
      </div>
    </div>
  );
}

/** How the crowd changes stop by stop until you get off. */
export function JourneyStrip({ trip }: { trip: Trip }) {
  const max = trip.journey.reduce((m, j) => Math.max(m, whole(j.level)), 0);
  return (
    <div>
      <div className="flex h-14 gap-[2px]">
        {trip.journey.map((j) => {
          const n = whole(j.level);
          return (
            <div key={j.code + j.minute} className="flex h-full flex-1 flex-col justify-end" title={`${j.station}: level ${n}`}>
              <div
                className="w-full rounded-t-[2px]"
                style={{ height: `${(n / 5) * 100}%`, background: levelColor(n), opacity: n === max ? 1 : 0.7 }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between gap-2 text-[11px] text-muted">
        <span className="truncate">{trip.from}</span>
        <span className="shrink-0">
          Most crowded at <b className="text-ink">{trip.peak.station}</b> ({whole(trip.peak.level)})
        </span>
        <span className="truncate text-right">{trip.to}</span>
      </div>
    </div>
  );
}

/** "7 min late · Pf 4", with a green dot when it's RailRadar's live data. */
export function LiveNote({ live }: { live: LiveInfo | null }) {
  if (!live) return null;
  const late = live.delay_min;
  const text =
    late >= 2 ? `${late} min late` : late <= -2 ? `${-late} min early` : "on time";
  return (
    <span className="inline-flex items-center gap-1">
      {live.source === "railradar" && (
        <span className="h-1.5 w-1.5 rounded-full bg-[#1f8a4c]" title="Live from RailRadar" />
      )}
      <span className={late >= 2 ? "font-semibold text-[#b3261e]" : "text-[#1f8a4c]"}>
        {text}
        {live.source === "reports" ? " (reported)" : ""}
      </span>
    </span>
  );
}
