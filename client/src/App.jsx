import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Recovery from "./pages/Recovery";
import Register from "./pages/Register";
import Chat from "./pages/Chat";
import AppLoader from "./pages/AppLoader";

const Stories = lazy(() => import("./pages/Stories"));
const LinkedPost = lazy(() => import("./pages/LinkedPost"));
const Review = lazy(() => import("./pages/Review"));

const Welcome = lazy(() => import("./pages/Welcome"));
const Preview = lazy(() => import("./pages/Preview"));

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Suspense fallback={null}><Welcome /></Suspense>} />
        <Route path="/preview" element={<Suspense fallback={null}><Preview /></Suspense>} />
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<Recovery key="request" />} />
        <Route path="/reset-password" element={<Recovery key="reset" confirm />} />
        <Route path="/register" element={<Register key="start" />} />

        <Route path="/verify-email" element={<Register key="confirm" confirm />} />

        {/* Protected Chat Route */}
        <Route
          path="/chat"
          element={
            <AppLoader>
              <Chat />
            </AppLoader>
          }
        />

        <Route path="/stories/:id?" element={
          <AppLoader><Suspense fallback={<p role="status">Loading stories…</p>}><Stories /></Suspense></AppLoader>
        } />
        <Route path="/posts/:id" element={
          <AppLoader>
            <Suspense fallback={<p role="status">Loading post…</p>}><LinkedPost /></Suspense>
          </AppLoader>
        } />
        <Route path="/review" element={
          <AppLoader>
            <Suspense fallback={<p role="status">Loading report review…</p>}><Review /></Suspense>
          </AppLoader>
        } />

        {/* Default Redirect */}
        <Route path="*" element={<Navigate to="/chat" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;