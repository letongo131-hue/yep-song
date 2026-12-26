import { createRoot } from "react-dom/client";
import "../lib/fonts";
import "./player.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(<App />);
