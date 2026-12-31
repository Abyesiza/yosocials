export type ThemePreference = "light" | "dark" | "system";

export const THEME_KEY = "ys-theme";

/** Follows the device until someone picks light or dark. Runs in <head> before paint so a saved dark preference never flashes light. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

export function readTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "dark" || saved === "light" ? saved : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(preference: ThemePreference): void {
  try {
    localStorage.setItem(THEME_KEY, preference);
  } catch {
    // Private mode: the choice still applies for this page view.
  }
  const dark =
    preference === "dark" ||
    (preference === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** Event fired on window when the theme changes, so every toggle on the page stays in step. */
export const THEME_CHANGED = "ys-theme-changed";

export function setTheme(preference: ThemePreference): void {
  applyTheme(preference);
  window.dispatchEvent(new Event(THEME_CHANGED));
}

export const isDark = () => document.documentElement.classList.contains("dark");
