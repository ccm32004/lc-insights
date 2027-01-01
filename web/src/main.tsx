/** Entry point: mount <App /> into the #root div in index.html. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

const rootElement = document.getElementById("root");

if (rootElement == null) {
  throw new Error("index.html is missing <div id=\"root\">");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);
