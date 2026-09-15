import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PAIT_VERSION } from "./version";
import "./styles.css";

document.title = `PAIT ${PAIT_VERSION} — Personal AI Team`;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
