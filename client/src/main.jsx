import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from "@tanstack/react-query";
import { cache } from "./cache/client";
import App from './App.jsx'

import "./styles/emerald.css"
import "./styles/mobile.css"
document.body.dataset.chatnovaTheme = localStorage.getItem("chatnova_theme") || "light";

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={cache}><App /></QueryClientProvider>
  </StrictMode>,
)
