import { useCallback, useEffect, useMemo, useState } from "react";
import AuthScreen from "./pages/AuthScreen";
import SOS from "./SOS";
import JourneyPlanner from "./pages/JourneyPlanner";
import DashboardPage from "./pages/Dashboard";
import ReportsPage from "./pages/Reports";
import AssistancePage from "./pages/Assistance";
import AdminPage from "./pages/Admin";
import { checkAdminAccess, loadReportTypes, loadSafetyReports } from "./api";
import "./shell.css";

const TOKEN_KEY = "saferoute.accessToken";
const EMAIL_KEY = "saferoute.email";

export default function App() {
  const [session, setSession] = useState(() => {
    const accessToken = localStorage.getItem(TOKEN_KEY);
    return accessToken ? { accessToken, email: localStorage.getItem(EMAIL_KEY) || "" } : null;
  });
  const [demoMode, setDemoMode] = useState(false);
  const [page, setPage] = useState("dashboard");
  const [reportTypes, setReportTypes] = useState({});
  const [typeError, setTypeError] = useState("");
  const [savedReports, setReports] = useState([]);
  const [reportError, setReportError] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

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
  const pageTitle = { dashboard: "Overview", planner: "Plan a journey", reports: "Community map", assistance: "Assistance tracking", admin: "Volunteer verification" }[page];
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
          {isAdmin && <button className={page === "admin" ? "active" : ""} onClick={() => setPage("admin")}><span>✓</span>Admin</button>}
        </nav>
        <div className="product-sidebar-bottom"><p><i /> Community observations help build a clearer picture.</p><button onClick={leaveAccount}>↪ &nbsp;{session ? "Sign out" : "Exit demo"}</button></div>
      </aside>
      <div className="product-main">
        <header className="product-topbar"><div><span>SAFEROUTE / {pageTitle.toUpperCase()}</span><strong>{page === "dashboard" ? `Welcome, ${email}` : pageTitle}</strong></div><div className="product-topbar-right"><span className="city-label"><i /> Bengaluru, India</span><span className={`mode-pill ${demoMode ? "demo" : ""}`}>{demoMode ? "Demo mode" : "Account"}</span><span className="product-avatar">{email.slice(0, 1).toUpperCase()}</span></div></header>
        {reportError && <div className="shell-notice" role="status">Community reports could not be loaded: {reportError}</div>}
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
