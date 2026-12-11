import React from "react";
import ReactDOM from "react-dom/client";

import "@xyflow/react/dist/style.css";

import { App } from "./App.tsx";
import "./styles/app.css";
import "./styles/workspace.css";
import "./styles/livePreview.css";
import "./styles/noteHeader.css";
import "./styles/graph.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Не найден корневой элемент #root");
}

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
