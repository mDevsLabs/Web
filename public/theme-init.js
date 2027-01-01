(() => {
  const html = document.documentElement;
  try {
    const stored = localStorage.getItem("theme") || "system";
    const resolved =
      stored === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : stored;
    html.classList.remove("light", "dark");
    if (resolved === "light" || resolved === "dark") {
      html.classList.add(resolved);
      html.style.colorScheme = resolved;
    }
  } catch {}
  const lightColor = "hsl(0 0% 100%)";
  const darkColor = "hsl(240deg 10% 3.92%)";
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    document.head.appendChild(meta);
  }
  function updateThemeColor() {
    const isDark = html.classList.contains("dark");
    meta.setAttribute("content", isDark ? darkColor : lightColor);
  }
  const observer = new MutationObserver(updateThemeColor);
  observer.observe(html, { attributes: true, attributeFilter: ["class"] });
  updateThemeColor();
})();
