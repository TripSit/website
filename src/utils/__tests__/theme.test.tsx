import fs from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Header from "../../components/Header";
import ThemeSwitch from "../../components/ThemeSwitch";
import {
  chooseTheme,
  followDeviceTheme,
  palettes,
  THEME_KEY,
  themeScript,
} from "../theme";

// A device whose light/dark setting the test controls, standing in for matchMedia.
function device(light: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: light,
    media: "(prefers-color-scheme: light)",
    addEventListener: (_: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      listeners.delete(listener),
  };
  window.matchMedia = (() => query) as unknown as typeof window.matchMedia;
  return {
    listeners,
    change(next: boolean) {
      query.matches = next;
      for (const listener of listeners) listener();
    },
  };
}

// The early script as the browser runs it: an inline <script>, on its own, from text.
function runEarlyScript() {
  const script = document.createElement("script");
  script.textContent = themeScript;
  document.head.append(script);
  script.remove();
}
const shown = () => document.documentElement.dataset.theme;

const noPreference = window.matchMedia;
afterEach(() => {
  window.matchMedia = noPreference;
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  jest.restoreAllMocks();
});

describe("the script that sets the theme before the page draws (#76)", () => {
  test("uses the visitor's choice over the device's setting", () => {
    device(false);
    localStorage.setItem(THEME_KEY, "light");
    runEarlyScript();
    expect(shown()).toBe("light");
  });

  test.each([
    [true, "light"],
    [false, "dark"],
  ])(
    "follows the device without a choice (light device: %s)",
    (light, theme) => {
      device(light);
      runEarlyScript();
      expect(shown()).toBe(theme);
    },
  );

  test("ignores a stored value that isn't a theme", () => {
    device(true);
    localStorage.setItem(THEME_KEY, "sepia");
    runEarlyScript();
    expect(shown()).toBe("light");
  });

  test("still sets a theme when storage is blocked", () => {
    device(true);
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    runEarlyScript();
    expect(shown()).toBe("light");
  });
});

test("remembers a chosen theme and shows it", () => {
  chooseTheme("light");
  expect(shown()).toBe("light");
  expect(localStorage.getItem(THEME_KEY)).toBe("light");
});

test("shows a chosen theme even when storage is blocked", () => {
  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  chooseTheme("light");
  expect(shown()).toBe("light");
});

test("follows the device's setting as it changes, until a theme is chosen", () => {
  const phone = device(false);
  const stop = followDeviceTheme();
  phone.change(true);
  expect(shown()).toBe("light");
  phone.change(false);
  expect(shown()).toBe("dark");

  chooseTheme("light");
  phone.change(false);
  expect(shown()).toBe("light");

  stop();
  expect(phone.listeners.size).toBe(0);
});

test("the switch names the theme it switches to, and switches", () => {
  document.documentElement.dataset.theme = "dark";
  render(<ThemeSwitch />);
  fireEvent.click(screen.getByRole("button", { name: "Use the light theme" }));
  expect(shown()).toBe("light");
  expect(localStorage.getItem(THEME_KEY)).toBe("light");
  fireEvent.click(screen.getByRole("button", { name: "Use the dark theme" }));
  expect(shown()).toBe("dark");
});

test("the switch follows a theme change from elsewhere", () => {
  document.documentElement.dataset.theme = "dark";
  const phone = device(false);
  render(<ThemeSwitch />);
  const stop = followDeviceTheme();
  act(() => phone.change(true));
  expect(
    screen.getByRole("button", { name: "Use the dark theme" }),
  ).toBeInTheDocument();
  stop();
});

test("the header has the switch on every screen size", () => {
  render(<Header />);
  const toggle = screen.getByRole("button", { name: /^Use the .* theme$/ });
  // Not in the desktop nav or the mobile menu, which hide at one size or the other.
  expect(toggle.closest("nav")).toBeNull();
  expect(toggle).not.toHaveClass("hidden");
});

// The charts and particles take the palette as values (src/utils/theme.ts); the pages take it
// from the CSS. The two have to agree.
test.each(["dark", "light"] as const)(
  "the %s palette matches src/styles/tailwind.css",
  (theme) => {
    const css = fs.readFileSync(
      path.join(__dirname, "../../styles/tailwind.css"),
      "utf8",
    );
    const selector =
      theme === "dark"
        ? ':root,\n[data-theme="dark"] {'
        : '[data-theme="light"] {';
    const start = css.indexOf(selector);
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("}", start));
    const values = Object.fromEntries(
      [...block.matchAll(/--([a-z]+): (#[0-9a-f]{6});/g)].map(
        ([, name, value]) => [name, value],
      ),
    );
    expect(values).toMatchObject(palettes[theme]);
  },
);
