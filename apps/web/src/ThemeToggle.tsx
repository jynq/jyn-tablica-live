import { Icon } from "./Icon";
import { useText } from "./language";
import { setTheme, useTheme } from "./theme";

export function ThemeToggle() {
  const text = useText();
  const dark = useTheme() === "dark";
  const label = dark ? text.toLight : text.toDark;
  return (
    <button type="button" className="theme-toggle" onClick={(e) => setTheme(dark ? "light" : "dark", e.currentTarget)} aria-label={label} title={label} data-testid="theme-toggle">
      <Icon name={dark ? "sun" : "moon"} />
    </button>
  );
}
