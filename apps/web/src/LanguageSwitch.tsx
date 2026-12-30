import { LANGUAGES } from "./i18n";
import { setLanguage, useLanguage, useText } from "./language";

export function LanguageSwitch() {
  const language = useLanguage();
  const text = useText();
  return (
    <div className="languages" role="group" aria-label={text.language}>
      {LANGUAGES.map((code) => (
        <button key={code} type="button" className="btn btn-small" lang={code} aria-pressed={code === language} onClick={() => setLanguage(code)}>
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
