"use client";
import { useEffect, useState } from "react";

type Theme = "dark" | "light" | "system";

/** Dark (default), light or match the device. Stored on this device only. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved theme once on mount
    setTheme((localStorage.getItem("haven-theme") as Theme) || "dark");
  }, []);
  function pick(t: Theme) {
    setTheme(t);
    localStorage.setItem("haven-theme", t);
    const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  }
  return (
    <div className="inline-flex rounded-lg border border-line p-0.5" role="radiogroup" aria-label="Theme">
      {(["dark", "light", "system"] as Theme[]).map((t) => (
        <button key={t} role="radio" aria-checked={theme === t} onClick={() => pick(t)} className={`rounded-md px-3 py-1 text-sm capitalize ${theme === t ? "bg-hover text-ink" : "text-muted"}`}>
          {t === "system" ? "Match device" : t}
        </button>
      ))}
    </div>
  );
}
