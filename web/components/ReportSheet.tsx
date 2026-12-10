"use client";

import { useState } from "react";
import { api, type CoachClass, type ReportResult, type Section, type Trip } from "@/lib/api";
import { deviceId, getPosition } from "@/lib/device";
import { LEVEL_COLOR, LEVEL_HINT, LEVEL_TINT, to12h } from "@/lib/levels";
import { useT } from "@/lib/i18n";

/** The 5-second report: pick where you are, tap a level, done. */
export default function ReportSheet({
  trip,
  rain,
  onClose,
  onDone,
}: {
  trip: Trip;
  rain: boolean;
  onClose: () => void;
  onDone: (r: ReportResult) => void;
}) {
  const { level: levelName } = useT();
  const [section, setSection] = useState<Section>("middle");
  const [cls, setCls] = useState<CoachClass>("general");
  const [delay, setDelay] = useState<string>("");
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(level: number) {
    setSending(level);
    setError(null);
    const pos = await getPosition(3000);
    try {
      const r = await api.report({
        device_id: deviceId(),
        train_id: trip.train.id,
        station_id: trip.station_id,
        section,
        coach_class: cls,
        level,
        rain,
        ...(delay !== "" ? { delay_min: Number(delay) } : {}),
        ...(pos ?? {}),
      });
      if (!r.accepted) setError(r.detail ?? "Report not accepted");
      else onDone(r);
    } catch {
      setError("Couldn't reach the server. Check your connection.");
    } finally {
      setSending(null);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div
        className="sheet w-full max-w-xl rounded-t-2xl bg-card px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Report crowd"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" />
        <div className="mb-3">
          <div className="text-lg font-semibold">How crowded is it?</div>
          <div className="text-sm text-muted">
            {to12h(trip.depart)} {trip.train.destination} {trip.train.kind} at {trip.from}
          </div>
        </div>

        <Segmented
          label="Where are you?"
          value={section}
          onChange={(v) => setSection(v as Section)}
          options={[
            ["front", "Front"],
            ["middle", "Middle"],
            ["back", "Back"],
          ]}
        />
        <Segmented
          label="Coach"
          value={cls}
          onChange={(v) => setCls(v as CoachClass)}
          options={[
            ["general", "General"],
            ["ladies", "Ladies"],
            ["first", "First class"],
          ]}
        />

        <Segmented
          label="Running late? (optional)"
          value={delay}
          onChange={setDelay}
          options={[
            ["", "Don't know"],
            ["0", "On time"],
            ["5", "~5 min"],
            ["10", "~10 min"],
            ["20", "20+"],
          ]}
        />

        <div className="mt-3 grid gap-1.5">
          {[1, 2, 3, 4, 5].map((l) => (
            <button
              key={l}
              disabled={sending !== null}
              onClick={() => send(l)}
              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition active:scale-[0.99] disabled:opacity-60"
              style={{ background: LEVEL_TINT[l] }}
            >
              <span
                className="tabular flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg font-bold text-white"
                style={{ background: LEVEL_COLOR[l] }}
              >
                {l}
              </span>
              <span className="flex-1">
                <span className="block font-semibold">{levelName(l)}</span>
                <span className="block text-xs text-muted">{LEVEL_HINT[l]}</span>
              </span>
              {sending === l && <span className="text-xs text-muted">Sending…</span>}
            </button>
          ))}
        </div>
        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <p className="mt-3 text-xs text-muted">
          Reports count when you're near a station. People whose reports match what others see get more weight.
        </p>
      </div>
    </div>
  );
}

function Segmented({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <div className="mb-2">
      <div className="mb-1 text-xs text-muted">{label}</div>
      <div className="grid grid-flow-col gap-1 rounded-lg bg-paper p-1">
        {options.map(([v, l]) => (
          <button
            key={v}
            onClick={() => onChange(v)}
            className={`rounded-md py-1.5 text-sm ${value === v ? "bg-card font-semibold shadow-sm" : "text-muted"}`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}
