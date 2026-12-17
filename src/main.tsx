import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "overlayscrollbars/overlayscrollbars.css";
import "./index.css";
import App from "./App.tsx";

history.scrollRestoration = "manual";
window.scrollTo(0, 0);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
