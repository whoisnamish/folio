import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./tailwind.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "./ds.css";
import "./flows.css";
import "./onboarding.css";
import { App } from "./App.tsx";
import { registerWorker } from "./ui/push.ts";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
// Receives push notifications while Folio is closed.
registerWorker();
