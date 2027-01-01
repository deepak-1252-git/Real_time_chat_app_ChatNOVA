import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from "@tanstack/react-query";
import { cache } from "./cache/client";
import App from './App.jsx'

import { android } from "./android/bridge";
import { initializeTheme } from "./theme"
import "./styles/tokens.css"
import "./styles/emerald.css"
import "./styles/mobile.css"
initializeTheme();

// Android can retain :focus-visible after a touch or a route's auto-focus.
// Keep keyboard navigation visible, including when using a physical keyboard.
if (android || /Android/i.test(navigator.userAgent)) {
    const root = document.documentElement;
    const touch = () => { root.dataset.androidInput = "pointer"; };
    const keyboard = event => {
        if (event.key === "Tab" || event.key?.startsWith("Arrow")) root.dataset.androidInput = "keyboard";
    };
    touch();
    window.addEventListener("pointerdown", touch, true);
    window.addEventListener("keydown", keyboard, true);
    if (import.meta.hot) import.meta.hot.dispose(() => {
        window.removeEventListener("pointerdown", touch, true);
        window.removeEventListener("keydown", keyboard, true);
    });
}
const AndroidSetup = import.meta.env.MODE === "android" ? lazy(() => import("./android/AndroidSetup")) : null;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={cache}>
      <App />
      {AndroidSetup && <Suspense fallback={null}><AndroidSetup /></Suspense>}
    </QueryClientProvider>
  </StrictMode>,
)
