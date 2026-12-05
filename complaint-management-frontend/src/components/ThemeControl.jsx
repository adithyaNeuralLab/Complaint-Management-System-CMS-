import { useEffect, useId, useState } from "react";
import { IconMonitor, IconMoon, IconSun } from "./Icons.jsx";

function getStoredScheme() {
  try {
    const stored = localStorage.getItem("color-scheme");
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}

function getSystemScheme() {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function applySchemeMeta(scheme) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute(
      "content",
      scheme === "system" ? "light dark" : scheme
    );
  }
}

export function ThemeControl() {
  const popoverId = useId();
  const [scheme, setScheme] = useState(getStoredScheme);
  const [systemScheme, setSystemScheme] = useState(getSystemScheme);

  useEffect(() => {
    applySchemeMeta(scheme);
  }, [scheme]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = (event) => {
      setSystemScheme(event.matches ? "dark" : "light");
    };
    const handleStorage = (event) => {
      if (event.key === "color-scheme") {
        setScheme(
          event.newValue === "light" || event.newValue === "dark"
            ? event.newValue
            : "system"
        );
      }
    };

    media.addEventListener("change", handleMediaChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      media.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const handleSelect = (nextScheme) => {
    setScheme(nextScheme);
    applySchemeMeta(nextScheme);
    try {
      if (nextScheme === "system") {
        localStorage.removeItem("color-scheme");
      } else {
        localStorage.setItem("color-scheme", nextScheme);
      }
    } catch {
      // Ignore storage failures when site data is blocked
    }
  };

  const resolvedScheme = scheme === "system" ? systemScheme : scheme;

  return (
    <div className="theme-control-wrapper">
      <button
        type="button"
        className="btn btn-ghost btn-icon-label"
        popoverTarget={popoverId}
        aria-label="Display theme settings"
      >
        {resolvedScheme === "dark" ? <IconMoon size={16} /> : <IconSun size={16} />}
        <span>Theme</span>
      </button>

      <div id={popoverId} popover="auto" className="theme-popover">
        <fieldset className="theme-fieldset">
          <legend className="theme-legend">Color theme</legend>

          <label className="theme-option">
            <input
              type="radio"
              name="theme-scheme"
              value="system"
              checked={scheme === "system"}
              onChange={() => handleSelect("system")}
            />
            <IconMonitor size={15} />
            <span>System (Currently {systemScheme})</span>
          </label>

          <label className="theme-option">
            <input
              type="radio"
              name="theme-scheme"
              value="light"
              checked={scheme === "light"}
              onChange={() => handleSelect("light")}
            />
            <IconSun size={15} />
            <span>Light</span>
          </label>

          <label className="theme-option">
            <input
              type="radio"
              name="theme-scheme"
              value="dark"
              checked={scheme === "dark"}
              onChange={() => handleSelect("dark")}
            />
            <IconMoon size={15} />
            <span>Dark</span>
          </label>
        </fieldset>
      </div>
    </div>
  );
}
