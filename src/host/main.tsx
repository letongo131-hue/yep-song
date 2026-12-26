import { createRoot } from "react-dom/client";
import "../lib/fonts";
import "../screen/screen.css";
import "./host.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(<App />);
