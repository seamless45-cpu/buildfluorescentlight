import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

const host = document.getElementById("root")!;
// The page ships a preboot panel inside #root so the first paint is the app's own black rather
// than a white flash. render() *appends* into its container, so that panel has to be removed:
// left in place it sits on top of the app at z-index 40, animating a loading bar over a room
// that has already loaded. A blank #root for one frame is white, so the panel is kept until the
// React tree is in the DOM, then taken out.
const preboot = host.querySelector(".preboot");
const root = createRoot(host);

root.render(
  <StrictMode>
    <App />
  </StrictMode>
);

if (preboot) {
  // React commits synchronously for the initial render in practice, but a microtask is the
  // reliable point to remove it and still happen before the browser paints.
  queueMicrotask(() => preboot.remove());
}
