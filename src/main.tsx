import { createRoot } from "react-dom/client";
import { HelmetProvider } from "react-helmet-async";
import App from "./App.tsx";
import "./index.css";
import { initPointerGlow } from "@/lib/pointerGlow";
import { reloadOnStaleChunk } from "@/lib/staleChunk";

reloadOnStaleChunk();
initPointerGlow();

createRoot(document.getElementById("root")!).render(
  <HelmetProvider>
    <App />
  </HelmetProvider>
);
