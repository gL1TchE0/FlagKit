/** 13:04:05.123 */
export function formatClock(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** "completionRate" / "total_tasks" -> "Completion rate" / "Total tasks" */
export function humanizeKey(key) {
  const words = String(key)
    .replace(/[._-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Compact one-line preview of any flag value. */
export function previewValue(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  return JSON.stringify(value);
}

/** True if the string is a colour the browser understands. */
export function isValidCssColor(value) {
  return typeof value === "string" && typeof CSS !== "undefined" && CSS.supports("color", value);
}
