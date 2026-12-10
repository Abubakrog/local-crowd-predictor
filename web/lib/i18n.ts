"use client";

import { useEffect, useState } from "react";

/** Interface text in English, Marathi and Hindi. Messages written by the server stay in English. */
export type Lang = "en" | "mr" | "hi";

export const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "mr", label: "मराठी" },
  { id: "hi", label: "हिंदी" },
];

const STRINGS = {
  trains: { en: "Trains", mr: "गाड्या", hi: "ट्रेनें" },
  live: { en: "Live", mr: "लाइव्ह", hi: "लाइव" },
  map: { en: "Map", mr: "नकाशा", hi: "नक्शा" },
  line: { en: "Line", mr: "मार्ग", hi: "लाइन" },
  you: { en: "You", mr: "तुम्ही", hi: "आप" },
  tagline: { en: "How packed is your next local?", mr: "तुमची पुढची लोकल किती भरलेली आहे?", hi: "आपकी अगली लोकल कितनी भरी है?" },
  from: { en: "From", mr: "कुठून", hi: "कहाँ से" },
  to: { en: "To", mr: "कुठे", hi: "कहाँ तक" },
  leaveAt: { en: "Leave at", mr: "निघण्याची वेळ", hi: "निकलने का समय" },
  arriveBy: { en: "Arrive by", mr: "पोहोचण्याची वेळ", hi: "पहुँचने का समय" },
  now: { en: "Now", mr: "आता", hi: "अभी" },
  allTrains: { en: "All trains", mr: "सर्व गाड्या", hi: "सभी ट्रेनें" },
  fast: { en: "Fast", mr: "जलद", hi: "फ़ास्ट" },
  slow: { en: "Slow", mr: "धिमी", hi: "स्लो" },
  raining: { en: "Raining", mr: "पाऊस", hi: "बारिश" },
  auto: { en: "auto", mr: "आपोआप", hi: "अपने आप" },
  bestTime: { en: "Best time to leave", mr: "निघण्याची सर्वात चांगली वेळ", hi: "निकलने का सबसे अच्छा समय" },
  reportCrowd: { en: "Report crowd", mr: "गर्दी कळवा", hi: "भीड़ बताएं" },
  setUsual: { en: "Set as usual", mr: "नेहमीची गाडी", hi: "रोज़ की ट्रेन" },
  myUsual: { en: "My usual", mr: "माझी नेहमीची", hi: "मेरी रोज़ की" },
  seatAt: { en: "Seats usually free up at {s}", mr: "{s} ला सहसा जागा मिळते", hi: "{s} पर अक्सर सीट मिल जाती है" },
  seatBoarding: { en: "You'll usually find a seat when you board", mr: "चढताना सहसा जागा मिळते", hi: "चढ़ते समय अक्सर सीट मिल जाती है" },
  seatNone: { en: "A seat is unlikely on this trip", mr: "या प्रवासात जागा मिळणे कठीण", hi: "इस सफ़र में सीट मिलना मुश्किल है" },
  savedTrips: { en: "Saved trips", mr: "जतन केलेले प्रवास", hi: "सेव की गई यात्राएं" },
  saveTrip: { en: "Save trip", mr: "प्रवास जतन करा", hi: "यात्रा सेव करें" },
  bestTimes: { en: "Best times for this trip", mr: "या प्रवासासाठी उत्तम वेळा", hi: "इस यात्रा के लिए सबसे अच्छे समय" },
  language: { en: "Language", mr: "भाषा", hi: "भाषा" },
  l1: { en: "Empty", mr: "रिकामी", hi: "खाली" },
  l2: { en: "Seats free", mr: "जागा आहे", hi: "सीट खाली" },
  l3: { en: "Standing", mr: "उभे राहावे लागेल", hi: "खड़े रहना होगा" },
  l4: { en: "Packed", mr: "खचाखच", hi: "खचाखच" },
  l5: { en: "Can't board", mr: "चढता येणार नाही", hi: "चढ़ नहीं पाएंगे" },
} as const;

export type Key = keyof typeof STRINGS;

export function getLang(): Lang {
  if (typeof window === "undefined") return "en";
  const v = localStorage.getItem("lang");
  return v === "mr" || v === "hi" ? v : "en";
}

export function setLang(l: Lang) {
  localStorage.setItem("lang", l);
  document.documentElement.lang = l;
  window.dispatchEvent(new Event("lang-changed"));
}

export function translate(lang: Lang, key: Key, vars?: Record<string, string>): string {
  let s: string = STRINGS[key][lang] ?? STRINGS[key].en;
  for (const [k, v] of Object.entries(vars ?? {})) s = s.replace(`{${k}}`, v);
  return s;
}

/** Starts in English (matches the server render), then switches to the saved language. */
export function useT() {
  const [lang, setL] = useState<Lang>("en");
  useEffect(() => {
    const sync = () => setL(getLang());
    sync();
    window.addEventListener("lang-changed", sync);
    return () => window.removeEventListener("lang-changed", sync);
  }, []);
  const t = (key: Key, vars?: Record<string, string>) => translate(lang, key, vars);
  const level = (n: number) => translate(lang, `l${Math.max(1, Math.min(5, Math.round(n)))}` as Key);
  return { t, level, lang };
}
