import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Recovery from "./pages/Recovery";
import Register from "./pages/Register";
import Chat from "./pages/Chat";
import AppLoader from "./pages/AppLoader";

const Stories = lazy(() => import("./pages/Stories"));
const LinkedPost = lazy(() => import("./pages/LinkedPost"));

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<Recovery key="request" />} />
        <Route path="/reset-password" element={<Recovery key="reset" confirm />} />
        <Route path="/register" element={<Register key="start" />} />

        <Route path="/verify-email" element={<Register key="confirm" confirm />} />

        {/* Protected Chat Route */}
        <Route element={<AppLoader />}>
          <Route path="/" element={<Navigate to="/chat" replace />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/stories/:id?" element={<Suspense fallback={null}><Stories /></Suspense>} />
          <Route path="/posts/:id" element={<Suspense fallback={null}><LinkedPost /></Suspense>} />
          <Route path="/review" element={<Navigate to="/chat?view=review" replace />} />
        </Route>

        {/* Default Redirect */}
        <Route path="*" element={<Navigate to="/chat" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;