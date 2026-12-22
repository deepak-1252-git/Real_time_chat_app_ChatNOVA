import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from "@tanstack/react-query";
import { cache } from "./cache/client";
import App from './App.jsx'

import { initializeTheme } from "./theme"
import "./styles/tokens.css"
import "./styles/emerald.css"
import "./styles/mobile.css"
initializeTheme();
const AndroidSetup = import.meta.env.MODE === "android" ? lazy(() => import("./android/AndroidSetup")) : null;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={cache}>
      <App />
      {AndroidSetup && <Suspense fallback={null}><AndroidSetup /></Suspense>}
    </QueryClientProvider>
  </StrictMode>,
)
