"use client";

import { useEffect } from "react";
import { startCommuteReminders } from "@/lib/commutes";
import { getLang } from "@/lib/i18n";

export default function ServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    document.documentElement.lang = getLang();
    return startCommuteReminders();
  }, []);
  return null;
}
