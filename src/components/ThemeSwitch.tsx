import { chooseTheme, useTheme } from "../utils/theme";
import { BiMoonStarsFill, BiSunFill } from "./icons";

// The header's light/dark switch (#76). It shows the theme it switches to: a sun on the dark
// theme, a moon on the light one. The icons follow data-theme in CSS, so the right one shows
// from the first paint, before React knows the theme.
export default function ThemeSwitch({
  className = "",
}: Readonly<{ className?: string }>) {
  const theme = useTheme();
  const next = theme === "light" ? "dark" : "light";
  const label = theme
    ? `Use the ${next} theme`
    : "Switch between the light and dark themes";

  return (
    <button
      type="button"
      className={`cursor-pointer rounded-lg p-2 text-xl leading-none text-mute transition hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan ${className}`.trim()}
      aria-label={label}
      title={label}
      onClick={() => chooseTheme(next)}
    >
      <span className="light:hidden">
        <BiSunFill />
      </span>
      <span className="hidden light:inline">
        <BiMoonStarsFill />
      </span>
    </button>
  );
}
