import { postLoginPath } from "../auth/postLinks";
import { authFetch } from "../auth/webSession";
import { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import "../styles/appLoader.css";

function AppLoader({ children }) {
  const location = useLocation();
  const [status, setStatus] = useState("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const onSignedOut = () => setStatus("signed-out");
    window.addEventListener("chatnova:signed-out", onSignedOut);
    async function checkAuth() {
      setStatus("checking");
      try {
        const response = await authFetch(`${import.meta.env.VITE_API_URL}/api/users/me`, {
          signal: controller.signal
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setStatus("signed-out");
          return;
        }
        if (!response.ok) throw new Error("Profile unavailable");
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!data.success || !data.user?.id) throw new Error("Profile unavailable");
        localStorage.setItem("user", JSON.stringify(data.user));
        setStatus("authenticated");
      } catch {
        if (!controller.signal.aborted) setStatus("unavailable");
      }
    }

    checkAuth();
    return () => {
      controller.abort();
      window.removeEventListener("chatnova:signed-out", onSignedOut);
    };
  }, [location.pathname, attempt]);

  if (status === "authenticated") return children;
  if (status === "signed-out") return <Navigate to={postLoginPath(location.pathname)} replace />;

  return (
    <div className="app-loader">
      <div className="loader-content">
        <div className="auth--logo">
          <img src="/favicon.jpg" alt="" className="logo--img" />
        </div>
        <h2>ChatNOVA</h2>
        {status === "checking" ? (
          <>
            <div className="loader-stage" aria-hidden="true">
              <div className="center-pin"></div>
              <div className="loader-spinner"></div>
            </div>
            <p role="status">Checking authentication...</p>
          </>
        ) : (
          <>
            <p role="status">Couldn't check your session. Check your connection and try again.</p>
            <button type="button" className="get-started-btn" onClick={() => setAttempt((value) => value + 1)}>
              Try again
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default AppLoader;
