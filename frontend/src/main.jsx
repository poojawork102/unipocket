import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Hide the full-screen loader (see public/index.html) once the app has rendered.
// It stays up for at least MIN_LOADER_MS from navigation start, so it never just flashes.
const MIN_LOADER_MS = 900;
const loader = document.getElementById("app-loader");
if (loader) {
  const wait = Math.max(0, MIN_LOADER_MS - performance.now());
  requestAnimationFrame(() => {
    setTimeout(() => {
      loader.classList.add("hide");
      setTimeout(() => loader.remove(), 450);
    }, wait);
  });
}
