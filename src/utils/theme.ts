// Light and dark themes (#76).
//
// The theme is the data-theme attribute on <html>, and src/styles/tailwind.css gives the
// palette its values for each. A visitor who chooses one with the header's switch keeps it
// (localStorage); everyone else gets their device's setting, and follows it if it changes.

import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

export const THEME_KEY = "theme";
const CHANGE = "themechange";
const LIGHT_QUERY = "(prefers-color-scheme: light)";

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    // Storage can be blocked (some private modes); the device setting still applies.
    return null;
  }
}

// The script _document puts in <head>, so the theme is set before the page draws and a light
// page never flashes dark first. It's sent as text, so it's written out here rather than built
// from a function's source, which a bundler or test coverage could rewrite.
export const themeScript = `(function () {
  var theme;
  try {
    theme = localStorage.getItem("${THEME_KEY}");
  } catch (e) {}
  if (theme !== "light" && theme !== "dark") {
    theme = matchMedia("${LIGHT_QUERY}").matches ? "light" : "dark";
  }
  document.documentElement.dataset.theme = theme;
})();`;

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function show(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  globalThis.dispatchEvent(new Event(CHANGE));
}

// The header's switch: show the theme and remember it.
export function chooseTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Not remembered, but still shown for this page.
  }
  show(theme);
}

// Until someone chooses, follow the device when its setting changes. Returns the cleanup.
export function followDeviceTheme(): () => void {
  if (typeof matchMedia !== "function") return () => {};
  const query = matchMedia(LIGHT_QUERY);
  const onChange = () => {
    if (!storedTheme()) show(query.matches ? "light" : "dark");
  };
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// The palette as values, for what has to be given colours rather than CSS (ApexCharts, canvas
// particles). The same values as src/styles/tailwind.css, which a test checks.
export const palettes = {
  dark: {
    night: "#0b0e1a",
    surface: "#141930",
    line: "#2a3152",
    ink: "#e9ecfb",
    mute: "#9aa3c7",
    violet: "#a06bff",
    cyan: "#46d8ec",
    amber: "#f2b94b",
  },
  light: {
    night: "#f5f6fb",
    surface: "#ffffff",
    line: "#c8cee3",
    ink: "#141930",
    mute: "#4b5478",
    violet: "#6a3fd0",
    cyan: "#0a6f80",
    amber: "#875700",
  },
} as const;

export type Palette = (typeof palettes)[Theme];

function subscribe(onChange: () => void) {
  globalThis.addEventListener(CHANGE, onChange);
  return () => globalThis.removeEventListener(CHANGE, onChange);
}

// The theme being shown, for what can't follow the CSS (chart colours drawn as values).
// The server doesn't know it, so it renders null and the browser fills it in.
export function useTheme(): Theme | null {
  return useSyncExternalStore(subscribe, currentTheme, () => null);
}

// The palette values of the theme being shown; the dark ones until the browser knows.
export function usePalette(): Palette {
  return palettes[useTheme() ?? "dark"];
}
