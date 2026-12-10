"use client";

import { api } from "./api";
import { notify } from "./device";

/** Trips you take every day, saved on this device. A reminder fires 10 minutes before, while the app is open. */
export interface Commute {
  id: string;
  name: string;
  from: string;
  to: string;
  time: string; // HH:MM you usually leave
  remind: boolean;
}

export function getCommutes(): Commute[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem("commutes") ?? "[]");
  } catch {
    return [];
  }
}

export function saveCommutes(list: Commute[]) {
  localStorage.setItem("commutes", JSON.stringify(list));
  window.dispatchEvent(new Event("commutes-changed"));
}

export function addCommute(c: Omit<Commute, "id" | "remind">) {
  const list = getCommutes().filter((x) => !(x.from === c.from && x.to === c.to && x.time === c.time));
  saveCommutes([...list, { ...c, id: crypto.randomUUID().slice(0, 8), remind: false }]);
}

function minutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Check once a minute; on weekdays, 10 minutes before a commute with reminders on, suggest the best train. */
export function startCommuteReminders(): () => void {
  const tick = async () => {
    const now = new Date();
    const day = now.getDay();
    if (day === 0 || day === 6) return;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    for (const c of getCommutes()) {
      if (!c.remind || minutes(c.time) - nowMin !== 10) continue;
      const key = `reminded-${c.id}-${now.toDateString()}`;
      if (sessionStorage.getItem(key)) continue;
      sessionStorage.setItem(key, "1");
      try {
        const s = await api.suggest({ from: c.from, to: c.to, time: c.time });
        notify(`${c.name}: leave in 10 min`, s.message);
      } catch {
        notify(`${c.name}: leave in 10 min`, `${c.from} to ${c.to}`);
      }
    }
  };
  tick();
  const id = setInterval(tick, 60_000);
  return () => clearInterval(id);
}
