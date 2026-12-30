import { Icon } from "./Icon";
import { setTheme, useTheme } from "./theme";

export function ThemeToggle() {
  const dark = useTheme() === "dark";
  const label = dark ? "Włącz jasny wygląd" : "Włącz ciemny wygląd";
  return (
    <button type="button" className="theme-toggle" onClick={() => setTheme(dark ? "light" : "dark")} aria-label={label} title={label} data-testid="theme-toggle">
      <Icon name={dark ? "sun" : "moon"} />
    </button>
  );
}
