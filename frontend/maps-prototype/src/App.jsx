import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AuthScreen from "./pages/AuthScreen";
import SOS from "./SOS";
import JourneyPlanner from "./pages/JourneyPlanner";
import DashboardPage from "./pages/Dashboard";
import ReportsPage from "./pages/Reports";
import AssistancePage from "./pages/Assistance";
import VolunteerPage from "./pages/Volunteer";
import AdminPage from "./pages/Admin";
import {
  checkAdminAccess,
  loadMyAssistanceRequests,
  loadOpenAssistanceRequests,
  loadReportTypes,
  loadSafetyReports,
  loadVolunteerProfile,
} from "./api";
import "./shell.css";

const TOKEN_KEY = "saferoute.accessToken";
const EMAIL_KEY = "saferoute.email";

const VOLUNTEER_PAGE_KEY = "saferoute.volunteerPage";

function readSession() {
  const accessToken = localStorage.getItem(TOKEN_KEY);
  return accessToken ? { accessToken, email: localStorage.getItem(EMAIL_KEY) || "" } : null;
}

export default function App() {
  const [session, setSession] = useState(readSession);
  const [demoMode, setDemoMode] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [page, setPage] = useState(() =>
    session && sessionStorage.getItem(VOLUNTEER_PAGE_KEY) ? "volunteer" : "dashboard"
  );

  useEffect(() => {
    if (page === "volunteer") sessionStorage.setItem(VOLUNTEER_PAGE_KEY, "1");
    else sessionStorage.removeItem(VOLUNTEER_PAGE_KEY);
  }, [page]);

  useEffect(() => {
    function syncAccount(event) {
      if (event.storageArea !== localStorage || ![TOKEN_KEY, EMAIL_KEY, null].includes(event.key)) return;
      setIsAdmin(false);
      setSession(readSession());
      setDemoMode(false);
      setPage("dashboard");
    }
    window.addEventListener("storage", syncAccount);
    return () => window.removeEventListener("storage", syncAccount);
  }, []);
  const [reportTypes, setReportTypes] = useState({});
  const [typeError, setTypeError] = useState("");
  const [savedReports, setReports] = useState([]);
  const [reportError, setReportError] = useState("");

  const reports = useMemo(() => savedReports.map(report => ({
    ...report,
    typeLabel: Object.hasOwn(reportTypes, report.report_type)
      ? reportTypes[report.report_type]
      : report.report_type?.replaceAll("_", " ") || "Community report",
  })), [savedReports, reportTypes]);

  const refreshTypes = useCallback(async () => {
    try {
      const types = await loadReportTypes();
      if (!Object.keys(types).length) throw new Error("No report types are available.");
      setReportTypes(types);
      setTypeError("");
    } catch (error) {
      setTypeError(error.message || "Could not load report types.");
    }
  }, []);

  const refreshReports = useCallback(async () => {
    try {
      setReports(await loadSafetyReports());
      setReportError("");
    } catch (error) {
      setReportError(error.message || "Could not load community reports.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (session && !demoMode) {
      checkAdminAccess().then(() => { if (active) setIsAdmin(true); }).catch(() => { if (active) setIsAdmin(false); });
    } else {
      setIsAdmin(false);
    }
    return () => { active = false; };
  }, [session, demoMode]);

  useEffect(() => {
    if (session || demoMode) {
      refreshReports();
      refreshTypes();
    }
  }, [session, demoMode, refreshReports, refreshTypes]);

  const seenOpenRequestIds = useRef(null);
  const previousMyRequestStatuses = useRef(new Map());

  useEffect(() => {
    let active = true;
    let inFlight = false;
    if (!session || demoMode) {
      seenOpenRequestIds.current = null;
      previousMyRequestStatuses.current = new Map();
      return undefined;
    }

    const notify = (title, body, tag) => {
      try {
        const notification = new Notification(title, { body, tag, icon: "/favicon.svg" });
        notification.onclick = () => {
          setPage("assistance");
          window.focus();
          notification.close();
        };
      } catch {
        // The Assistance page still shows the request or its final status.
      }
    };

    async function checkAssistanceNotifications() {
      if (inFlight) return;
      inFlight = true;
      try {
        const mine = await loadMyAssistanceRequests();
        if (!active) return;
        const previousStatuses = previousMyRequestStatuses.current;
        for (const request of mine) {
          if (request.requester_id === readUserId() && previousStatuses.get(request.id) === "open" && request.status === "unsuccessful" && "Notification" in window && Notification.permission === "granted") {
            notify("SafeRoute request expired", "No volunteer accepted within the response window. Your request expired; open Assistance to check its status.", `saferoute-expired-${request.id}`);
          }
        }
        previousMyRequestStatuses.current = new Map(
          mine.filter((request) => request.requester_id === readUserId()).map((request) => [request.id, request.status])
        );

        if (!("Notification" in window) || Notification.permission !== "granted") {
          seenOpenRequestIds.current = null;
          return;
        }
        const profile = await loadVolunteerProfile();
        if (!active) return;
        if (!profile.registered || !profile.is_verified || !profile.is_available) {
          seenOpenRequestIds.current = null;
          return;
        }
        const openRequests = await loadOpenAssistanceRequests();
        if (!active) return;
        const currentIds = new Set(openRequests.map((request) => request.id));
        if (seenOpenRequestIds.current !== null) {
          for (const request of openRequests) {
            if (seenOpenRequestIds.current.has(request.id)) continue;
            const minutesRemaining = Math.max(1, Math.ceil((new Date(request.expires_at).getTime() - Date.now()) / 60000));
            notify(
              "SafeRoute SOS nearby",
              `${request.requester_message} · about ${request.distance_km} km away · respond within ${minutesRemaining} minute${minutesRemaining === 1 ? "" : "s"}.`,
              `saferoute-assistance-${request.id}`
            );
          }
        }
        seenOpenRequestIds.current = currentIds;
      } catch {
        // Notifications are best-effort; existing Assistance APIs remain the source of truth.
      } finally {
        inFlight = false;
      }
    }

    checkAssistanceNotifications();
    const timer = window.setInterval(checkAssistanceNotifications, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [session, demoMode]);

  function onAuthenticated(result, email) {
    localStorage.setItem(TOKEN_KEY, result.access_token);
    localStorage.setItem(EMAIL_KEY, email || result.user?.email || "");
    setSession({ accessToken: result.access_token, email: email || result.user?.email || "" });
    setDemoMode(false);
    setPage("dashboard");
  }

  function leaveAccount() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(EMAIL_KEY);
    setSession(null);
    setDemoMode(false);
    setReports([]);
    setPage("dashboard");
    setIsAdmin(false);
  }

  if (!session && !demoMode) return <AuthScreen onAuthenticated={onAuthenticated} onDemo={() => setDemoMode(true)} />;

  const email = session?.email || "Guest";
  const pageTitle = { dashboard: "Overview", planner: "Plan a journey", reports: "Community map", assistance: "Assistance tracking", admin: "Volunteer verification", volunteer: "Volunteer" }[page];
  return (
    <div className="product-shell">
      <aside className="product-sidebar">
        <a className="product-brand" href="#overview" onClick={(event) => { event.preventDefault(); setPage("dashboard"); }}><span className="product-brand-mark">⌁</span><span>SafeRoute<small>Move with more confidence</small></span></a>
        <p className="product-nav-label">YOUR SPACE</p>
        <nav className="product-nav" aria-label="Main navigation">
          <button className={page === "dashboard" ? "active" : ""} onClick={() => setPage("dashboard")}><span>⌂</span>Overview</button>
          <button className={page === "planner" ? "active" : ""} onClick={() => setPage("planner")}><span>↗</span>Plan a journey</button>
          <button className={page === "reports" ? "active" : ""} onClick={() => setPage("reports")}><span>◎</span>Community map</button>
          <button className={page === "assistance" ? "active" : ""} onClick={() => setPage("assistance")}><span>♡</span>Assistance</button>
          {session && <button className={page === "volunteer" ? "active" : ""} aria-current={page === "volunteer" ? "page" : undefined} onClick={() => setPage("volunteer")}><span aria-hidden="true">♧</span>Volunteer</button>}
          {isAdmin && <button className={page === "admin" ? "active" : ""} onClick={() => setPage("admin")}><span>✓</span>Admin</button>}
        </nav>
        <div className="product-sidebar-bottom"><p><i /> Community observations help build a clearer picture.</p><button onClick={leaveAccount}><span aria-hidden="true">↪ &nbsp;</span>{session ? "Sign out" : "Exit demo"}</button></div>
      </aside>
      <div className="product-main">
        <header className="product-topbar"><div><span>SAFEROUTE / {pageTitle.toUpperCase()}</span><strong>{page === "dashboard" ? `Welcome, ${email}` : pageTitle}</strong></div><div className="product-topbar-right"><span className="city-label"><i /> Bengaluru, India</span><span className={`mode-pill ${demoMode ? "demo" : ""}`}>{demoMode ? "Demo mode" : "Account"}</span><span className="product-avatar">{email.slice(0, 1).toUpperCase()}</span><button className="mobile-sign-out" onClick={leaveAccount}>{session ? "Sign out" : "Exit demo"}</button></div></header>
        {reportError && page !== "volunteer" && <div className="shell-notice" role="status">Community reports could not be loaded: {reportError}</div>}
        {session && page === "volunteer" && (
          <VolunteerPage key={session.accessToken} email={email} accessToken={session.accessToken} onSignOut={leaveAccount} />
        )}
        {page === "dashboard" && <DashboardPage email={email} reports={reports} setPage={setPage} />}
        {page === "planner" && <JourneyPlanner reports={reports} />}
        {page === "reports" && <ReportsPage reports={reports} reportTypes={reportTypes} typeError={typeError} onRetryTypes={refreshTypes} onRefresh={refreshReports} onSaved={refreshReports} />}
        {page === "assistance" && <AssistancePage demoMode={demoMode} />}
        {page === "admin" && isAdmin && <AdminPage />}
        <footer className="product-footer"><span>SafeRoute · Bengaluru</span><span>Community safety estimates are not guarantees.</span></footer>
      </div>
      <SOS />
    </div>
  );
}

function readUserId() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return "";
    const encoded = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(encoded)).sub || "";
  } catch {
    return "";
  }
}
