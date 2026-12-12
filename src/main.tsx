import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { prefetch } from "./api.ts";
import "./tailwind.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "./ds.css";
import "./flows.css";
import "./onboarding.css";
import { App } from "./App.tsx";
import { registerWorker } from "./ui/push.ts";
import { installHaptics } from "./ui/haptics.ts";

// Ask for the first screen's data now, alongside the session check, not one round trip after it.
const firstTab = location.hash.slice(1) || "home";
// Only when this device was signed in last time (a hint kept by App), so signed-out visits stay quiet.
let signedIn = false;
try { signedIn = localStorage.getItem("folio-signed-in") === "1"; } catch { /* storage off */ }
prefetch(signedIn ? ["/me", "/accounts", "/categories", ...(firstTab === "home" ? ["/home", "/overview?months=7", "/transactions?newOnly=1"] : [])] : ["/me"]);
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
// Receives push notifications while Folio is closed.
registerWorker();
installHaptics();
