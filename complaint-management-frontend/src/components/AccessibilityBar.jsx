import { useEffect, useState } from "react";

export function AccessibilityBar({ onVoiceCommand, onFontScaleChange }) {
  const [fontScale, setFontScale] = useState(1);
  const [highContrast, setHighContrast] = useState(false);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    document.documentElement.style.fontSize = `${Math.round(fontScale * 100)}%`;
    onFontScaleChange?.(fontScale);
  }, [fontScale, onFontScaleChange]);

  useEffect(() => {
    document.documentElement.classList.toggle("a11y-high-contrast", highContrast);
  }, [highContrast]);

  const handleVoiceNav = () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      onVoiceCommand?.("unsupported");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || "";
      if (spoken) onVoiceCommand?.(spoken);
    };
    rec.start();
  };

  return (
    <div className="a11y-toolbar" role="region" aria-label="Accessibility controls">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => setFontScale((s) => Math.max(0.85, Number((s - 0.08).toFixed(2))))}
        aria-label="Decrease font size"
        title="Decrease text size"
      >
        <span aria-hidden="true">A-</span>
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => setFontScale(1)}
        aria-label="Reset font size"
        title="Reset text size"
      >
        <span aria-hidden="true">A</span>
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => setFontScale((s) => Math.min(1.3, Number((s + 0.08).toFixed(2))))}
        aria-label="Increase font size"
        title="Increase text size"
      >
        <span aria-hidden="true">A+</span>
      </button>
      <button
        type="button"
        className={`btn btn-sm ${highContrast ? "btn-primary" : "btn-ghost"}`}
        onClick={() => setHighContrast((v) => !v)}
        aria-pressed={highContrast}
        title="Toggle high contrast accessibility mode"
      >
        Contrast
      </button>
      <button
        type="button"
        className={`btn btn-sm ${listening ? "btn-danger" : "btn-ghost"}`}
        onClick={handleVoiceNav}
        title="Voice command navigation (e.g. 'open map', 'submit complaint', 'open SOS')"
      >
        {listening ? "Listening..." : "Voice Nav"}
      </button>
    </div>
  );
}
