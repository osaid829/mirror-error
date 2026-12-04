import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// One renderer, one React root. StrictMode's development double-mount would
// create and dispose two WebGL contexts on the same canvas; the scene owns a
// persistent renderer by design, so it is intentionally not enabled here.
createRoot(document.getElementById("root")!).render(<App />);
