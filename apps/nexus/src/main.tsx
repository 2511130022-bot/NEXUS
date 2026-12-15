import "@nexus/ui/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { createRuntime } from "./runtime";

const root = document.getElementById("root");
if (!root) throw new Error("No se encontró #root");

createRuntime()
  .then((runtime) => {
    createRoot(root).render(
      <StrictMode>
        <App runtime={runtime} />
      </StrictMode>,
    );
  })
  .catch((err: unknown) => {
    root.textContent = `NEXUS no pudo iniciar: ${err instanceof Error ? err.message : String(err)}`;
  });
