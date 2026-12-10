"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type StationTips as Tips, type TipSummary } from "@/lib/api";
import { deviceId } from "@/lib/device";

const SECTIONS = ["front", "middle", "back"] as const;

/** Commuter-sourced station knowledge: exits, lifts, escalators, the accessible coach. */
export default function StationTips({ station }: { station: string }) {
  const [tips, setTips] = useState<Tips | null>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(() => {
    api.tips(station, deviceId()).then(setTips).catch(() => setTips(null));
  }, [station]);

  useEffect(() => {
    load();
  }, [load]);

  async function vote(key: string, value: string) {
    try {
      await api.addTip(station, { device_id: deviceId(), key, value });
      setSaved("Thanks, saved");
      setTimeout(() => setSaved(null), 2000);
      load();
    } catch (e) {
      setSaved((e as Error).message);
    }
  }

  if (!tips) return null;
  const known = [tips.exit.up, tips.exit.down, tips.lift, tips.escalator, ...Object.values(tips.pwd_coach)].filter(Boolean).length;

  return (
    <section className="mt-3 rounded-2xl bg-card ring-1 ring-line">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-4 py-3 text-left" aria-expanded={open}>
        <span>
          <span className="font-semibold">Station tips</span>
          <span className="ml-2 text-sm text-muted">
            {known ? `${known} from commuters` : "none yet, add one"}
          </span>
        </span>
        <span className="text-sm text-muted">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-line px-4 pt-3 pb-4 text-sm">
          <p className="text-xs text-muted">
            Answers come from commuters, one vote each. Tap to add yours or change it.
            {saved && <span className="ml-2 font-semibold text-ink">{saved}</span>}
          </p>
          {(["up", "down"] as const).map((dir) => (
            <Question
              key={dir}
              title={`Nearest the exit, getting off a train going ${tips.directions[dir]}`}
              summary={tips.exit[dir]}
              options={SECTIONS}
              mine={tips.yours[`exit:${dir}`]}
              onVote={(v) => vote(`exit:${dir}`, v)}
            />
          ))}
          <Question
            title="Is there a lift?"
            summary={tips.lift}
            options={["yes", "no"]}
            mine={tips.yours.lift}
            onVote={(v) => vote("lift", v)}
          />
          <Question
            title="Is there an escalator?"
            summary={tips.escalator}
            options={["yes", "no"]}
            mine={tips.yours.escalator}
            onVote={(v) => vote("escalator", v)}
          />
          {Object.entries(tips.pwd_coach).map(([line, s]) => (
            <Question
              key={line}
              title={`${line} line: where is the coach for people with disabilities?`}
              summary={s}
              options={SECTIONS}
              mine={tips.yours[`pwd_coach:${line}`]}
              onVote={(v) => vote(`pwd_coach:${line}`, v)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Question({
  title,
  summary,
  options,
  mine,
  onVote,
}: {
  title: string;
  summary: TipSummary | null;
  options: readonly string[];
  mine?: string;
  onVote: (v: string) => void;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span>{title}</span>
        <span className="shrink-0 text-xs text-muted">
          {summary ? `${cap(summary.value)} · ${summary.votes}/${summary.total}` : "No answers yet"}
        </span>
      </div>
      <div className="mt-1.5 flex gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            onClick={() => onVote(o)}
            aria-pressed={mine === o}
            className={`flex-1 rounded-lg py-1.5 text-xs capitalize ring-1 ${mine === o ? "bg-ink text-white ring-ink" : "ring-line"}`}
          >
            {o}
            {summary?.counts[o] ? <span className="ml-1 opacity-60">{summary.counts[o]}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

function cap(s: string) {
  return s[0].toUpperCase() + s.slice(1);
}
