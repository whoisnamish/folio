import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { prefetch } from "./api.ts";
import "./tailwind.css";
import "./ds.css";
import "./flows.css";
import "./actions.css";
import "./glass.css";
import { App } from "./App.tsx";
import { Shared } from "./screens/Shared.tsx";
import { registerWorker } from "./ui/push.ts";
import { startSmear } from "./ui/smear.ts";
import { startScrollBlur } from "./ui/scrollBlur.ts";

/** A friend's link: one page, no account, nothing of the app behind it. */
const token = location.pathname.match(/^\/s\/([\w-]{24})\/?$/)?.[1];
if (token) createRoot(document.getElementById("root")!).render(<StrictMode><Shared token={token} /></StrictMode>);
else open();

function open() {
  // Ask for the first screen's data now, alongside the session check, not one round trip after it.
  const firstTab = location.hash.slice(1) || "home";
  // Only when this device was signed in last time (a hint kept by App), so signed-out visits stay quiet.
  let signedIn = false;
  try { signedIn = localStorage.getItem("folio-signed-in") === "1"; } catch { /* storage off */ }
  // Not signed in last time: the onboarding screens are needed first, so fetch them alongside /me.
  if (!signedIn) void import("./screens/Onboarding.tsx");
  prefetch(signedIn ? ["/me", "/accounts", "/categories", ...(firstTab === "home" ? ["/home", "/overview?months=7"] : [])] : ["/me"]);
  startSmear(); startScrollBlur();
  createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
  // Receives push notifications while Folio is closed.
  registerWorker();
}
