import { useScrollFeedback } from "./hooks/useScrollFeedback";
import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Recovery from "./pages/Recovery";
import Register from "./pages/Register";
import { loadChat, prepareChat } from "./chatRoute";
import AppLoader from "./pages/AppLoader";

// Start fetching alongside session restoration on a direct chat link.
if (["/", "/chat", "/chat/"].includes(location.pathname)) prepareChat();
function ChatRetry() {
  return <main className="app-loader"><div className="session-retry" role="alert">
    <p>Couldn’t load chats. Check your connection and try again.</p>
    <button onClick={() => window.location.reload()}>Reload chats</button>
  </div></main>;
}
const Chat = lazy(() => loadChat().catch(() => ({ default: ChatRetry })));
const Stories = lazy(() => import("./pages/Stories"));
const LinkedPost = lazy(() => import("./pages/LinkedPost"));

function App() {
    useScrollFeedback();
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login prepareChat={prepareChat} />} />
        <Route path="/forgot-password" element={<Recovery key="request" />} />
        <Route path="/reset-password" element={<Recovery key="reset" confirm />} />
        <Route path="/register" element={<Register key="start" />} />

        <Route path="/verify-email" element={<Register key="confirm" confirm />} />

        {/* Protected Chat Route */}
        <Route element={<AppLoader />}>
          <Route path="/" element={<Navigate to="/chat" replace />} />
          <Route path="/chat" element={<Suspense fallback={
            <main className="app-loader" role="status">Opening chats…</main>
          }><Chat /></Suspense>} />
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