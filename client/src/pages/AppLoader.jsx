import { postLoginPath } from "../auth/postLinks";
import { useQuery } from "@tanstack/react-query";
import { myProfile } from "../cache/profile";
import { observeSession } from "../cache/events";
import { clearSessionCache } from "../cache/client";
import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import "../styles/appLoader.css";

function AppLoader() {
  const location = useLocation();
  const [ended, setEnded] = useState(false);
  const { data, error, isFetching, refetch } = useQuery({
    ...myProfile, staleTime: Infinity, enabled: !ended, retryOnMount: true
  });
  const id = data?.id;
  useEffect(() => {
    const onSignedOut = () => setEnded(true);
    const restore = event => {
      if (event.persisted) {
        clearSessionCache();
        window.location.reload();
      }
    };
    window.addEventListener("chatnova:signed-out", onSignedOut);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("chatnova:signed-out", onSignedOut);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  useEffect(() => {
    if (id && !ended) return observeSession();
  }, [id, ended]);
  useEffect(() => {
    if (data && !ended) localStorage.setItem("user", JSON.stringify(data));
  }, [data, ended]);

  if (ended || error?.status === 401) return <Navigate to={postLoginPath(location.pathname, false, location.search)} replace />;
  if (id) return <Outlet />;

  return (
    <div className="app-loader">
      <div className="loader-content">
        <div className="auth--logo">
          <img src="/nova.svg" alt="" className="logo--img" />
        </div>
        <h2>ChatNOVA</h2>
        {isFetching ? (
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
            <button type="button" className="get-started-btn" onClick={() => refetch()}>
              Try again
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default AppLoader;
