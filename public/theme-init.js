/* Applies the saved theme before first paint (an external file, so the Content Security Policy allows it). */
try { var t = localStorage.getItem("folio-theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch (e) {}
