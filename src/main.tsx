import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

const host = document.getElementById("root")!;

let mounted = false;

// If anything throws before React paints, the page is a flat colour and looks like a broken page
// rather than a failed one. Say what happened instead: a thrown error is the one failure a player
// can report, and without this it is invisible.
const fail = (why: string) => {
  // Only a failure to *start* deserves a full-screen message. Once the app is drawing, a stray
  // error must not black out a working screen.
  if (mounted || document.querySelector(".startup-error")) return;
  const box = document.createElement("div");
  box.className = "startup-error";
  box.setAttribute("role", "alert");
  const title = document.createElement("h1");
  title.textContent = "Lumen could not start.";
  const detail = document.createElement("p");
  // textContent, not innerHTML: this string comes from an exception message.
  detail.textContent = why;
  const wrap = document.createElement("div");
  wrap.append(title, detail);
  box.append(wrap);
  host.appendChild(box);
};
window.addEventListener("error", (e) => fail(e.message || "An unknown error occurred."));
window.addEventListener("unhandledrejection", (e) =>
  fail(String((e.reason && e.reason.message) || e.reason || "An unknown error occurred.")),
);

/*
 * The page ships a static splash inside #root so the first paint is the app's own black rather
 * than a white flash.
 *
 * `createRoot().render()` *appends* into its container, so that splash has to be removed — left in
 * place it sits on top of the app at z-index 40 forever. It also does not commit synchronously:
 * render() schedules the work and returns. Removing the splash in a microtask (the first attempt)
 * therefore deleted it *before* React had painted anything, which is a blank page with no boot
 * screen at all — precisely the bug it was meant to fix, one layer down.
 *
 * The callback form of render() is the supported post-commit hook. One animation frame after it
 * the browser has painted the app, and the splash can go. If the callback never runs the splash
 * stays put: a loading screen is a far better failure than a blank one.
 */
const preboot = host.querySelector<HTMLElement>(".preboot");

// A render error inside the tree is a startup failure too, and React knows about it before the
// window does. Reporting it here catches the case the boot screen would otherwise hide.
const root = createRoot(host, {
  onUncaughtError: (error) => fail(error instanceof Error ? error.message : String(error)),
});

root.render(
  <StrictMode>
    <App />
  </StrictMode>,
);

/*
 * Wait for React to actually paint, then take the splash away.
 *
 * There is no post-commit callback on `root.render()` in React 19, so the wait is done by
 * watching for the thing that only exists once the app is in the DOM: `App` renders a <main>
 * element. Two frames after that, the browser has painted it. Polling is capped, and if the app
 * never appears the splash simply stays — a loading screen is a much better failure than a blank
 * page, which is what removing it too early produced.
 */
const painted = (n = 0) => {
  const app = host.querySelector("main");
  if (!app) {
    if (n < 240) requestAnimationFrame(() => painted(n + 1));
    return;
  }
  mounted = true;
  if (!preboot) return;
  // Fade rather than cut: the splash and the app's first frame are the same black, so a fade is
  // invisible when all is well and still harmless if a frame is dropped.
  preboot.style.opacity = "0";
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      preboot.style.pointerEvents = "none";
      preboot.remove();
    }),
  );
};
painted();
