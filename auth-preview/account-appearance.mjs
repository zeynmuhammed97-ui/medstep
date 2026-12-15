const fonts = { cairo: "'Cairo', sans-serif", system: "system-ui, sans-serif", arial: "Arial, sans-serif" };

export function applyAccountAppearance() {
  try {
    const savedPalette = localStorage.getItem("medstep_palette");
    const palette = { professional: "vibrant", elegant: "violet" }[savedPalette] ?? savedPalette;
    if (["violet", "vibrant", "bold"].includes(palette)) document.body.dataset.palette = palette;
    const light = localStorage.getItem("medstep_theme") === "light";
    document.body.classList.toggle("light-mode", light);
    const root = document.documentElement;
    root.style.colorScheme = light ? "light" : "dark";
    const chromeColor = getComputedStyle(document.body).getPropertyValue("--medstep-chrome-color").trim();
    if (chromeColor) document.querySelector('meta[name="theme-color"]').content = chromeColor;

    const preferences = JSON.parse(localStorage.getItem("medstep_preferences") || "{}");
    if (Object.hasOwn(fonts, preferences.fontFamily)) root.style.setProperty("--medstep-font-family", fonts[preferences.fontFamily]);
    if ([14, 15, 16, 18, 20].includes(Number(preferences.fontSize))) {
      root.style.setProperty("--medstep-reading-size", Number(preferences.fontSize) + "px");
    }
    if ([1.5, 1.7, 1.9, 2.1].includes(Number(preferences.lineHeight))) {
      root.style.setProperty("--medstep-line-height", String(Number(preferences.lineHeight)));
    }
  } catch { /* Keep the default appearance when storage is unavailable. */ }
}
