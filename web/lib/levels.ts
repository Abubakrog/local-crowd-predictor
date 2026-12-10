export const LEVEL_LABEL = ["", "Empty", "Seats free", "Standing", "Packed", "Can't board"];
export const LEVEL_HINT = [
  "",
  "Plenty of seats",
  "A few seats, easy standing",
  "Standing, room to move",
  "Squeezed in, hard to get off",
  "Doors jammed, you'll miss it",
];

// Green to red, tuned to stay readable as text on white and as fills under dark text.
export const LEVEL_COLOR = ["#999", "#1f8a4c", "#6f9a1f", "#c98a00", "#d4571a", "#b4232a"];
export const LEVEL_TINT = ["#eee", "#e3f3e9", "#eef3df", "#fbf0d4", "#fbe5d9", "#f8dcdc"];

/** Crowd levels are shown as whole numbers 1-5; decimals stay inside the model. */
export function whole(level: number): number {
  return Math.max(1, Math.min(5, Math.round(level)));
}

export const LINE_COLOR: Record<string, string> = {
  Western: "#c2410c",
  "Central Main": "#b91c1c",
  Harbour: "#1d4ed8",
  "Trans-Harbour": "#047857",
  "Port Line": "#6d28d9",
};

export function levelIndex(level: number): number {
  return Math.max(1, Math.min(5, Math.round(level)));
}

export function levelColor(level: number): string {
  return LEVEL_COLOR[levelIndex(level)];
}

export function levelTint(level: number): string {
  return LEVEL_TINT[levelIndex(level)];
}

export function levelLabel(level: number): string {
  return LEVEL_LABEL[levelIndex(level)];
}

export function to12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
}

export function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function ampm(hhmm: string): string {
  return Number(hhmm.split(":")[0]) % 24 < 12 ? "am" : "pm";
}
