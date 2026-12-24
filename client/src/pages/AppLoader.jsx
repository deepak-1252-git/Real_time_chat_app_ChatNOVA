import socket from "../socket";
import { android } from "../android/bridge";
import { postLoginPath } from "../auth/postLinks";
import { useQuery } from "@tanstack/react-query";
import { myProfile } from "../cache/profile";
import { observeSession } from "../cache/events";
import { clearSessionCache } from "../cache/client";
import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { applyTheme } from "../theme";
import PublishQueue from "../components/social/PublishQueue";
import { NovaWord } from "../components/auth/AuthShell";
import "../styles/appLoader.css";

function cachedUsername() {
  try {
    const name = JSON.parse(localStorage.getItem("user"))?.username;
    return typeof name === "string" ? name.slice(0, 40) : "";
  } catch { return ""; }
}

function AppLoader() {
  const location = useLocation();
  const [cachedName] = useState(cachedUsername);
  const [ended, setEnded] = useState(false);
  const { data, error, isFetching, refetch } = useQuery({
    ...myProfile, staleTime: Infinity, enabled: !ended, retryOnMount: true, refetchOnReconnect: true
  });
  const id = data?.id;
  const theme = data?.preferences?.theme;
  useLayoutEffect(() => {
    if (id && !ended) applyTheme(theme);
  }, [id, theme, ended]);
  const navigate = useNavigate();
  const openNotification = useEffectEvent((path, options) => navigate(path, options));
  const [connecting, setConnecting] = useState("");
  useEffect(() => {
    if (!id || ended) return;
    let timer;
    function update() {
      clearTimeout(timer);
      if (!navigator.onLine) setConnecting("Offline");
      else if (socket.connected) setConnecting("");
      else timer = setTimeout(() => setConnecting(navigator.onLine ? "Connecting…" : "Offline"), 450);
    }
    socket.on("connect", update);
    socket.on("disconnect", update);
    socket.on("connect_error", update);
    window.addEventListener("chatnova-resume", update);
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    update();
    return () => {
      clearTimeout(timer);
      socket.off("connect", update);
      socket.off("disconnect", update);
      socket.off("connect_error", update);
      window.removeEventListener("chatnova-resume", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, [id, ended]);
  useEffect(() => {
    if (!android || !id || ended) return;
    let active = true;
    let stop;
    import("../android/notifications").then(({ watchPush }) => {
      if (active) stop = watchPush(id, openNotification);
    });
    return () => { active = false; stop?.(); };
  }, [id, ended]);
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
  if (id) return <PublishQueue key={id} owner={id}>
    {connecting && <div className="nova-connection" data-offline={connecting === "Offline"}
      role="status" aria-live="polite">{connecting}</div>}
    <Outlet />
  </PublishQueue>;

  return (
    <main className="app-loader" aria-busy={isFetching}>
      {isFetching ? (
        <div className="nova-loading" role="status" aria-label="Opening ChatNOVA">
          <NovaWord />
          {cachedName && <span className="session-account">@{cachedName}</span>}
        </div>
      ) : (
        <section className="session-retry">
          <img src="/nova.svg" alt="ChatNOVA" width="52" height="52" />
          {cachedName && <strong className="session-account">@{cachedName}</strong>}
          <p role="status">{navigator.onLine
            ? "Couldn’t connect to ChatNOVA. Check your connection and try again."
            : "You’re offline. Reconnect to open your chats."}</p>
          <button type="button" onClick={() => refetch()}>Try again</button>
        </section>
      )}
    </main>
  );
}

export default AppLoader;
