// The player's own settings, kept in this browser.
const KEY = "headliner.settings.v1";

export interface Settings {
  /** "easy": pressing a fret key plays the note. "strum": hold the fret and hit a strum key, like a guitar controller. */
  keyMode: "easy" | "strum";
  volume: number; // 0..1
  /** Seconds of highway on screen: lower is faster notes. */
  ahead: number;
  part: "guitar" | "bass" | "drums";
  difficulty: "easy" | "medium" | "hard" | "expert";
}
const DEFAULTS: Settings = { keyMode: "easy", volume: 0.9, ahead: 1.6, part: "guitar", difficulty: "medium" };

let current: Settings | null = null;
export function settings(): Settings {
  if (current) return current;
  let saved: Partial<Settings> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { /* private mode */ }
  current = { ...DEFAULTS, ...saved };
  return current;
}
export function saveSettings(patch: Partial<Settings>) {
  current = { ...settings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode */ }
  return current;
}
