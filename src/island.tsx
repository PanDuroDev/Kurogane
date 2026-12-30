import React from "react";
import ReactDOM from "react-dom/client";
import MusicIsland from "./components/music/MusicIsland";
import { applyDocumentLocale } from "./lib/i18n";
import { startTooltips } from "./lib/tooltips";
import { startVisualEffects } from "./lib/visual-effects";
import "./styles/ui/goo.css";
import "./styles/player/island.css";
import "./styles/ui/tooltips.css";
import "./styles/player/sung-words.css";

applyDocumentLocale();
startTooltips();
// Settings → Animations and Glass, chosen in the main window, apply here too.
startVisualEffects();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <MusicIsland />
  </React.StrictMode>,
);
