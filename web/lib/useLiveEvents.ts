"use client";

import { useEffect, useRef } from "react";

export interface LiveEvent {
  type: "report" | "reset";
  train_id?: number;
  station_id?: number;
  section?: string;
  level?: number;
  overall?: number;
}

/** Server-sent events from the API, with a polling fallback if the stream can't be held open. */
export function useLiveEvents(onEvent: (e: LiveEvent) => void, onPoll?: () => void) {
  const handler = useRef(onEvent);
  const poll = useRef(onPoll);
  handler.current = onEvent;
  poll.current = onPoll;

  useEffect(() => {
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let failures = 0;

    const startPolling = () => {
      if (!timer && poll.current) timer = setInterval(() => poll.current?.(), 20000);
    };

    try {
      es = new EventSource("/api/events");
      es.onmessage = (m) => {
        failures = 0;
        try {
          handler.current(JSON.parse(m.data));
        } catch {
          /* ignore malformed */
        }
      };
      es.onerror = () => {
        failures += 1;
        if (failures >= 3) {
          es?.close();
          startPolling();
        }
      };
    } catch {
      startPolling();
    }
    return () => {
      es?.close();
      if (timer) clearInterval(timer);
    };
  }, []);
}
