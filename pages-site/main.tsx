import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AtlasApp } from "@/components/atlas/atlas-app";
import "@/styles.css";

const root = document.getElementById("app");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <AtlasApp />
    </StrictMode>,
  );
}
