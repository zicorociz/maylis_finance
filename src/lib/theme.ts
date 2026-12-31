import { useSyncExternalStore } from "react";

/** Light is the default; dark is a `dark` class on <html>. The choice stays in this browser. */
export type Theme = "light" | "dark";
export const THEME_KEY = "maylis_theme";
/** Browser chrome colour, equal to each theme's background token. */
export const THEME_COLOR: Record<Theme, string> = { light: "#f8fafc", dark: "#09090b" };

/** Runs inline in <head>, before anything is painted, so a reload never flashes white. It also
 * adds the theme-color tag: a tag rendered by React would be duplicated on hydration as soon
 * as its value differs from the server's. */
export const THEME_SCRIPT = `(function(){var d=false;try{d=localStorage.getItem("${THEME_KEY}")==="dark"}catch(e){}document.documentElement.classList.toggle("dark",d);var m=document.createElement("meta");m.setAttribute("name","theme-color");m.setAttribute("content",d?"${THEME_COLOR.dark}":"${THEME_COLOR.light}");document.head.appendChild(m)})()`;

const listeners = new Set<() => void>();

function apply(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  listeners.forEach((notify) => notify());
}
let fadeTimer: ReturnType<typeof setTimeout> | undefined;
export function setTheme(theme: Theme) {
  // Cross-fade a change the member makes; the first paint and other tabs switch at once.
  const root = document.documentElement;
  root.classList.add("theme-fade");
  clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => root.classList.remove("theme-fade"), 350);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* storage can be disabled; the theme still applies until the page closes */
  }
  apply(theme);
}
function onStorage(event: StorageEvent) {
  // Another tab changed the theme.
  if (event.key === THEME_KEY) apply(event.newValue === "dark" ? "dark" : "light");
}
function subscribe(notify: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}
const current = (): Theme =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

export function useTheme() {
  const theme = useSyncExternalStore<Theme>(subscribe, current, () => "light");
  return { theme, setTheme, toggle: () => setTheme(theme === "dark" ? "light" : "dark") };
}
