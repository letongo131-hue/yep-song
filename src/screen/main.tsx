import { createRoot } from "react-dom/client";
import "../lib/fonts";
import "./screen.css";
import "./page.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(<App />);
