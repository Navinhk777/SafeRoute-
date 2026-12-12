import { useState } from "react";
import { login, register } from "../authApi";
import "../auth.css";

export default function AuthScreen({ onAuthenticated, onDemo }) {
  const [mode, setMode] = useState("login");
  const [volunteerOptIn, setVolunteerOptIn] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("status");
  const [busy, setBusy] = useState(false);

  function changeMode(nextMode) {
    setMode(nextMode);
    setVolunteerOptIn(false);
    setMessage("");
    setMessageType("status");
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") || "").trim().toLowerCase();
    const password = String(data.get("password") || "");
    setMessage("");
    if (mode === "register" && password !== data.get("confirmPassword")) {
      setMessageType("error");
      setMessage("Those passwords do not match. Please try again.");
      return;
    }

    setBusy(true);
    try {
      const result = mode === "login" ? await login(email, password) : await register(email, password, volunteerOptIn);
      if (!result.access_token) {
        changeMode("login");
        setMessageType("status");
        setMessage("Your account request was received. If email confirmation is enabled, confirm your address and then sign in.");
        form.reset();
        return;
      }
      onAuthenticated(result, email);
    } catch (error) {
      setMessageType("error");
      setMessage(error.message || "Could not complete authentication. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-story" aria-label="About SafeRoute">
        <div className="auth-brand"><span className="auth-brand-mark" aria-hidden="true">⌁</span><span>SafeRoute</span></div>
        <div className="auth-story-copy">
          <p className="auth-kicker">A little more peace of mind</p>
          <h1>Feel more confident getting where you’re going.</h1>
          <p>Explore walking routes, view community observations along the way, and stay connected with people you trust.</p>
        </div>
        <div className="auth-map-art" aria-hidden="true"><span className="auth-map-road road-one" /><span className="auth-map-road road-two" /><span className="auth-map-road road-three" /><span className="auth-map-route"><i className="auth-map-pin start-pin" /><i className="auth-map-pin end-pin" /></span><span className="auth-map-label label-one">HOME</span><span className="auth-map-label label-two">YOUR WAY</span></div>
        <p className="auth-story-note">Safety estimates are guidance, not a guarantee. Trust your instincts.</p>
      </section>
      <section className="auth-panel" aria-label={mode === "login" ? "Sign in" : "Create account"}>
        <div className="auth-panel-inner">
          <p className="auth-preview-label"><span aria-hidden="true" /> Connected to SafeRoute account services</p>
          <h2>{mode === "login" ? "Welcome back" : "Create your account"}</h2>
          <p className="auth-intro">{mode === "login" ? "Sign in to open your dashboard and plan a journey." : "Create an account with your email and password."}</p>
          <div className="auth-mode-switch" aria-label="Account options"><button type="button" aria-pressed={mode === "login"} onClick={() => changeMode("login")}>Log in</button><button type="button" aria-pressed={mode === "register"} onClick={() => changeMode("register")}>Create account</button></div>
          <form className="auth-form" onSubmit={submit}>
            <label>Email address<input type="email" name="email" autoComplete="email" placeholder="you@example.com" maxLength={320} required /></label>
            <label>Password<input type="password" name="password" autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="At least 8 characters" minLength={8} maxLength={128} required /></label>
            {mode === "register" && <label>Confirm password<input type="password" name="confirmPassword" autoComplete="new-password" placeholder="Enter it again" minLength={8} maxLength={128} required /></label>}
            {mode === "register" && (
              <label className="auth-volunteer-opt-in">
                <input
                  type="checkbox"
                  name="volunteerOptIn"
                  checked={volunteerOptIn}
                  onChange={(event) => setVolunteerOptIn(event.target.checked)}
                />
                <span>
                  <strong>I want to register as a SafeRoute volunteer</strong>
                  <small>This is optional. You can choose when to be available later.</small>
                </span>
              </label>
            )}
            <button className="auth-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
          </form>
          {message && <p className={`auth-message ${messageType}`} role={messageType === "error" ? "alert" : "status"} aria-live={messageType === "error" ? "assertive" : "polite"}>{message}</p>}
          <p className="auth-privacy-note"><span aria-hidden="true">●</span> Your password is sent to the configured FastAPI auth endpoint and is not stored by this app.</p>
          <div className="auth-divider"><span>or</span></div>
          <button type="button" className="auth-demo-button" onClick={onDemo}>Continue in demo mode</button>
          <p className="auth-demo-caption">Use sample route data without creating or verifying an account.</p>
        </div>
        <p className="auth-mobile-note">Safety estimates are guidance, not a guarantee. Trust your instincts.</p>
      </section>
    </main>
  );
}
