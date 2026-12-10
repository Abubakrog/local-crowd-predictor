export type Section = "front" | "middle" | "back";
export type CoachClass = "general" | "ladies" | "first";

export interface SectionPrediction {
  level: number;
  general: number;
  ladies: number;
  first: number;
  baseline: number;
  live: number | null;
  live_weight: number;
  reports: number;
}

export interface Prediction {
  overall: number;
  baseline_overall: number;
  sections: Record<Section, SectionPrediction>;
  best_section: Section;
  reports: number;
  confidence: "live" | "some reports" | "estimate";
  source: "model" | "rules";
}

export interface TrainLabel {
  id: number;
  number: string;
  code: string | null;
  line: string;
  line_short: string;
  ladies_special: boolean;
  direction: "up" | "down";
  kind: "fast" | "slow";
  coaches: number;
  ac: boolean;
  origin: string;
  destination: string;
  destination_code: string;
}

export interface Coach {
  n: number;
  section: Section;
  class: CoachClass;
  level: number;
}

export interface Trip {
  train: TrainLabel;
  from: string;
  to: string;
  station_id: number;
  depart: string;
  depart_min: number;
  arrive: string;
  arrive_min: number;
  duration: number;
  stops_between: number;
  platform: string | null;
  prediction: Prediction;
  journey: { station: string; code: string; minute: number; level: number }[];
  peak: { station: string; level: number };
  coach_map: Coach[];
  live: LiveInfo | null;
  seat: { when: "boarding" | "after" | "none"; station: string | null; after_min: number | null };
  fare: { km: number | null; uts_url: string; second: number | null; first: number | null; ac: number | null; source: string | null };
  exit_tip: TipSummary | null;
  disruptions: Disruption[];
}

export interface TipSummary {
  value: string;
  votes: number;
  total: number;
  counts: Record<string, number>;
}

export interface Disruption {
  id: number;
  line: string;
  kind: "block" | "cancellation" | "waterlogging" | "other";
  message: string;
  from_station: string | null;
  to_station: string | null;
  starts_at: string;
  ends_at: string;
  source_url: string | null;
}

export interface StationTips {
  station: string;
  exit: { up: TipSummary | null; down: TipSummary | null };
  lift: TipSummary | null;
  escalator: TipSummary | null;
  pwd_coach: Record<string, TipSummary | null>;
  directions: { up: string; down: string };
  yours: Record<string, string>;
}

export interface UserStats {
  streak_days: number;
  reported_today: boolean;
  week_reports: number;
  helped_week: number;
  helped_total: number;
  month_rank: { line: string; rank: number; of: number; reports: number } | null;
}

export interface Leaderboard {
  line: string;
  month: string;
  reporters: number;
  top: { rank: number; name: string; reports: number; you: boolean }[];
}

export interface Accuracy {
  date: string | null;
  day?: string;
  reports: number;
  expected_level?: number;
  reported_level?: number;
  verdict?: string;
}

export interface Pattern {
  from: string;
  to: string;
  hours: number[];
  rows: { label: string; levels: (number | null)[] }[];
  tip?: string;
}

export interface Positions {
  line: string;
  now: string;
  stations: { name: string; code: string; short: string }[];
  trains: {
    id: number;
    number: string;
    direction: "up" | "down";
    kind: "fast" | "slow";
    destination: string;
    destination_code: string;
    x: number;
    at: string;
    next: string;
    delay_min: number;
    source: string;
    ac: boolean;
    crowd: number;
  }[];
}

export interface WeatherNow {
  raining: boolean | null;
  precipitation_mm?: number;
  source: string;
}

/** Running info for a trip that's soon: from RailRadar, or from commuters' delay reports. */
export interface LiveInfo {
  source: "railradar" | "reports";
  status: string | null;
  expected: string;
  expected_min: number;
  delay_min: number;
  platform: string | null;
  cancelled: boolean;
  departed: boolean;
}

export interface TripsResponse {
  live: boolean;
  live_source: "railradar" | "reports" | null;
  from: string;
  to: string;
  time: string;
  date: string;
  day_type: string;
  rain: boolean;
  trips: Trip[];
  journeys: Journey[];
  rain_auto: boolean;
  cancelled: number;
  disruptions: Disruption[];
}

export interface Journey {
  legs: [Trip, Trip];
  change_at: string;
  walk_min: number;
  wait_min: number;
  depart: string;
  depart_min: number;
  arrive: string;
  arrive_min: number;
  duration: number;
  level: number;
  connection_at_risk: boolean;
}

export interface BoardRow {
  train: Omit<TrainLabel, "id"> & { id: number | null };
  scheduled: string;
  expected: string;
  delay_min: number;
  minutes_away: number;
  status: string;
  where: string | null;
  terminates: boolean;
  platform: string | null;
  source: "timetable" | "reports" | "railradar";
  station_id: number;
  crowd: number | null;
  best_section: Section | null;
  reports: number;
  not_in_timetable?: boolean;
}

export interface Board {
  station: string;
  code: string;
  lines: string[];
  now: string;
  live_source: "timetable" | "railradar";
  rows: BoardRow[];
  disruptions: Disruption[];
}

export interface SuggestResponse {
  mode: "depart" | "arrive_by";
  message: string;
  best: Trip;
  default: Trip;
  options: Trip[];
}

export interface Station {
  id: number;
  code: string;
  name: string;
  line: string;
  lines: string[];
  km: number;
  lat: number;
  lng: number;
  platforms: number | null;
  interchange: boolean;
}

export interface LiveResponse {
  train: TrainLabel;
  station: string;
  depart: string;
  prediction: Prediction;
  coach_map: Coach[];
  delta_vs_usual: number;
  unusual: boolean;
  message: string | null;
  recent_reports: { section: Section; coach_class: CoachClass; level: number; station: string; age_sec: number }[];
}

export interface ReportResult {
  accepted: boolean;
  detail?: string;
  weight?: number;
  trust_score?: number;
  agreement?: "agrees" | "disagrees" | null;
  notes?: string[];
  prediction?: Prediction;
}

export interface Meta {
  stations: number;
  trains: number;
  reports_total: number;
  live_trains: number;
  baseline_source: string;
  model_run: { model: string; train_rows: number; mae_model: number; mae_rules: number; created_at: number } | null;
  strict_checks: boolean;
  railradar: {
    enabled: boolean;
    calls_this_month: number;
    monthly_limit: number;
    remaining_at_railradar: number | null;
    last_error: string | null;
  };
  data_credit: string;
  lines: string[];
  now: string;
  day_type: string;
}

export interface Heatmap {
  hours: number[];
  rows: { station: string; code: string; levels: (number | null)[] }[];
}

export interface UserInfo {
  id: string;
  trust_score: number;
  report_count: number;
  recent: { train: TrainLabel; depart: string; station: string; section: Section; coach_class: CoachClass; level: number; created_at: number }[];
}

async function get<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== "") qs.set(k, String(v));
  const res = await fetch(`/api${path}${qs.size ? `?${qs}` : ""}`, { cache: "no-store" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail ?? `Request failed (${res.status})`);
  }
  return res.json();
}

export const api = {
  stations: () => get<Station[]>("/stations"),
  meta: () => get<Meta>("/meta"),
  trips: (p: { from: string; to: string; time?: string; rain?: boolean; kind?: string; limit?: number; date?: string }) =>
    get<TripsResponse>("/trips", p),
  suggest: (p: { from: string; to: string; time?: string; arrive_by?: string; rain?: boolean }) =>
    get<SuggestResponse>("/suggest", p),
  live: (trainId: number, stationId?: number) =>
    get<LiveResponse>(`/trains/${trainId}/live`, { station_id: stationId }),
  heatmap: (p: { line: string; direction: string; day: string; kind: string }) => get<Heatmap>("/heatmap", p),
  board: (station: string, line?: string) => get<Board>(`/stations/${encodeURIComponent(station)}/board`, { line }),
  user: (id: string) => get<UserInfo>(`/users/${id}`),
  report: async (body: {
    device_id: string;
    train_id: number;
    station_id: number;
    section: Section;
    coach_class: CoachClass;
    level: number;
    lat?: number;
    lng?: number;
    rain?: boolean;
    delay_min?: number;
  }): Promise<ReportResult> => {
    const res = await fetch("/api/reports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.json();
  },
  resetLive: () => fetch("/api/admin/reset-live", { method: "POST" }),
  tips: (station: string, device_id?: string) =>
    get<StationTips>(`/stations/${encodeURIComponent(station)}/tips`, { device_id }),
  addTip: async (station: string, body: { device_id: string; key: string; value: string }) => {
    const res = await fetch(`/api/stations/${encodeURIComponent(station)}/tips`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail ?? "Couldn't save");
    return res.json() as Promise<{ ok: boolean; summary: TipSummary }>;
  },
  stats: (id: string) => get<UserStats>(`/users/${id}/stats`),
  leaderboard: (line: string, device_id?: string) => get<Leaderboard>("/leaderboard", { line, device_id }),
  accuracy: (trainId: number) => get<Accuracy>(`/trains/${trainId}/accuracy`),
  pattern: (from: string, to: string) => get<Pattern>("/pattern", { from, to }),
  positions: (line: string) => get<Positions>(`/lines/${encodeURIComponent(line)}/positions`),
  weather: () => get<WeatherNow>("/weather"),
  disruptions: (line?: string) => get<Disruption[]>("/disruptions", { line }),
};
