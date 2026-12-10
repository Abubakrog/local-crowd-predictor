"use client";

// Anonymous device id: no sign-up, but enough to rate-limit and build a trust score.
export function deviceId(): string {
  if (typeof window === "undefined") return "";
  let id = localStorage.getItem("device_id");
  if (!id) {
    id = "dev-" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    localStorage.setItem("device_id", id);
  }
  return id;
}

export interface UsualTrain {
  trainId: number;
  stationId: number;
  label: string; // e.g. "8:42 Virar fast from Andheri"
}

export function getUsual(): UsualTrain | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(localStorage.getItem("usual_train") ?? "null");
  } catch {
    return null;
  }
}

export function setUsual(u: UsualTrain | null) {
  if (u) localStorage.setItem("usual_train", JSON.stringify(u));
  else localStorage.removeItem("usual_train");
  window.dispatchEvent(new Event("usual-changed"));
}

export function getPosition(timeoutMs = 4000): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    const timer = setTimeout(() => resolve(null), timeoutMs + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
    );
  });
}

export async function notify(title: string, body: string) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) reg.showNotification(title, { body, icon: "/icon-192.png", tag: "usual-train" });
  else new Notification(title, { body });
}
