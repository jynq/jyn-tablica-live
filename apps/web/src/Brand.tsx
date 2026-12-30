import { useText } from "./language";

export function Brand() {
  const text = useText();
  return (
    <a className="brand" href="https://jyn.com.pl/" target="_blank" rel="noopener" aria-label={text.author} data-testid="brand">
      <span>&lt;</span>JYN<span>/&gt;</span>
    </a>
  );
}
