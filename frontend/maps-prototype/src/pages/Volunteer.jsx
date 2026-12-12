import { useEffect, useRef, useState } from "react";
import { loadVolunteer, registerVolunteer, setVolunteerAvailability, updateVolunteer } from "../api";
import { normalizePhone } from "../contacts";
import "../volunteer.css";

const reviewLabels = { pending: "Pending", approved: "Approved", rejected: "Rejected" };
const singleLine = /^[^\p{Cc}\u2028\u2029]{2,80}$/u;

function VolunteerForm({ profile, email, busy, onSave, onCancel }) {
  const [errors, setErrors] = useState({});

  function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const phone = data.get("phone").trim();
    const details = {
      full_name: data.get("full_name").trim(),
      phone: normalizePhone(phone),
      area: data.get("area").trim(),
      skills: data.get("skills").trim(),
    };
    const issues = {};
    if (!singleLine.test(details.full_name)) issues.full_name = "Enter your full name in 2 to 80 characters on one line.";
    if (!/^\+?[0-9 ().-]+$/.test(phone) || !/^\+?[0-9]{7,15}$/.test(details.phone)) {
      issues.phone = "Enter 7 to 15 digits, with an optional + at the start.";
    }
    if (!singleLine.test(details.area)) issues.area = "Enter your neighbourhood in 2 to 80 characters on one line.";
    setErrors(issues);
    const firstError = Object.keys(issues)[0];
    if (firstError) {
      form.elements.namedItem(firstError).focus();
      return;
    }
    onSave(details);
  }

  function validation(name) {
    return {
      "aria-invalid": Boolean(errors[name]),
      "aria-describedby": errors[name] ? name + "-error" : undefined,
      onChange: () => {
        if (errors[name]) setErrors({ ...errors, [name]: "" });
      },
    };
  }

  return (
    <form className="product-card volunteer-form" onSubmit={submit} noValidate>
      <h2>{profile ? "Edit profile" : "Your details"}</h2>
      <fieldset disabled={busy}>
        <div>
          <label htmlFor="vol-name">Full name</label>
          <input id="vol-name" name="full_name" autoComplete="name" required maxLength={80}
            defaultValue={profile?.full_name} {...validation("full_name")} />
          {errors.full_name && <small id="full_name-error" role="alert">{errors.full_name}</small>}
        </div>
        <div>
          <label htmlFor="vol-email">Account email</label>
          <input id="vol-email" type="email" value={email} readOnly />
        </div>
        <div>
          <label htmlFor="vol-phone">Phone number</label>
          <input id="vol-phone" name="phone" type="tel" autoComplete="tel" required maxLength={32}
            placeholder="+91 98765 43210" defaultValue={profile?.phone} {...validation("phone")} />
          {errors.phone && <small id="phone-error" role="alert">{errors.phone}</small>}
        </div>
        <div>
          <label htmlFor="vol-area">Volunteer area</label>
          <input id="vol-area" name="area" required maxLength={80} placeholder="e.g. Indiranagar"
            defaultValue={profile?.area} {...validation("area")} />
          {errors.area && <small id="area-error" role="alert">{errors.area}</small>}
        </div>
        <div className="volunteer-wide">
          <label htmlFor="vol-skills">Skills and interests <span>(optional)</span></label>
          <textarea id="vol-skills" name="skills" rows={3} maxLength={300} defaultValue={profile?.skills}
            placeholder="e.g. Kannada translation, community outreach" />
        </div>
      </fieldset>
      <div className="volunteer-row">
        <button type="submit" className="product-primary" disabled={busy}>
          {busy ? "Saving…" : profile ? "Save changes" : "Register as volunteer"}
        </button>
        {profile && <button type="button" className="product-secondary" disabled={busy} onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function RegistrationGuide() {
  return (
    <aside className="product-card volunteer-guide">
      <svg width="104" height="72" viewBox="0 0 104 72" fill="none" aria-hidden="true">
        <path d="M9 58H40C59 58 62 35 41 35H23C8 35 8 15 22 15H49" stroke="#c9dcca" strokeWidth="2" strokeDasharray="4 4" />
        <circle cx="9" cy="58" r="6" fill="#f3cd90" />
        <path d="M77 60S53 36 53 26a24 24 0 0 1 48 0C101 36 77 60 77 60Z" fill="#fffaf0" />
        <path d="M77 38 66 27C59 18 71 11 77 19 83 11 95 18 88 27Z" fill="#b7674d" />
      </svg>
      <h2>After you register</h2>
      <p>Your application starts as pending. Check your profile for updates on verification and approval.</p>
      <p>After verification, you can turn on availability and share your location for nearby requests.</p>
    </aside>
  );
}

function VolunteerStatus({ profile, busy, onToggle, onRefresh }) {
  const { is_available: available, approval_status: approval, is_verified: verified } = profile;
  return (
    <aside className="volunteer-status">
      <section className="product-card">
        <div className="volunteer-row">
          <h2 id="vol-availability">Availability</h2>
          <button type="button" role="switch" aria-checked={available} aria-labelledby="vol-availability"
            disabled={Boolean(busy) || (!verified && !available)} className="volunteer-switch" onClick={onToggle}>
            {busy === "toggle" ? "Saving…" : available ? "On" : "Off"}<span />
          </button>
        </div>
        <p>{verified ? "Switching on shares your current Bengaluru location for nearby requests. Switching off clears it." : "Availability stays off until your account is verified."}</p>
      </section>
      <section className="product-card">
        <h2>Application status</h2>
        <dl>
          <div className="volunteer-row">
            <dt>Verification</dt>
            <dd className={verified ? "approved" : ""}>{verified ? "Verified" : "Not verified"}</dd>
          </div>
          <div className="volunteer-row">
            <dt>Approval</dt>
            <dd className={approval}>{reviewLabels[approval]}</dd>
          </div>
        </dl>
        <button type="button" className="product-secondary" disabled={Boolean(busy)} onClick={onRefresh}>
          {busy === "refresh" ? "Refreshing…" : "Refresh status"}
        </button>
      </section>
    </aside>
  );
}

export default function VolunteerPage({ email, accessToken, onSignOut }) {
  // Undefined until a successful read. Only a confirmed null opens registration.
  const [profile, setProfile] = useState();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState("load");
  const [error, setError] = useState(null);
  const [message, setMessage] = useState("");
  const heading = useRef(null);
  const alert = useRef(null);

  useEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);

  useEffect(() => {
    let active = true;
    loadVolunteer(accessToken)
      .then(result => { if (active) setProfile(result); })
      .catch(reason => { if (active) setError(reason); })
      .finally(() => { if (active) setBusy(""); });
    return () => { active = false; };
  }, [accessToken]);

  function changeMode(next) {
    setEditing(next);
    setMessage("");
    setError(null);
    heading.current?.focus();
  }

  async function perform(action, request, success) {
    if (busy) return;
    setBusy(action);
    setError(null);
    setMessage("");
    try {
      const result = await request();
      setProfile(result);
      setEditing(false);
      setMessage(previous => previous || success);
      if (action === "save") heading.current?.focus();
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy("");
    }
  }

  async function save(details) {
    if (profile) return perform("save", () => updateVolunteer(accessToken, details), "Profile saved.");
    return perform("save", async () => {
      try {
        return await registerVolunteer(accessToken, details);
      } catch (reason) {
        if (reason.status !== 409) throw reason;
        const existing = await loadVolunteer(accessToken);
        if (!existing) throw reason;
        setMessage("You’re already registered. Your existing profile is shown below.");
        return existing;
      }
    }, "Registration complete.");
  }

  const expired = error?.status === 401;
  return (
    <main className="product-page volunteer-page">
      <div className="page-intro">
        <div>
          <p className="product-eyebrow">COMMUNITY VOLUNTEERS</p>
          <h1 tabIndex={-1} ref={heading}>{profile === null && !expired ? "Become a volunteer" : "Volunteer profile"}</h1>
          {!expired && profile === null && <p className="product-muted">Tell us how to reach you and where you’d like to help.</p>}
        </div>
      </div>
      {busy === "load" && <p role="status">Loading your volunteer profile…</p>}
      {message && <p className="form-notice success" role="status">{message}</p>}
      {expired ? (
        <div className="product-card">
          <p role="alert" ref={alert} tabIndex={-1}>Your session has expired. Sign in again to continue.</p>
          <button className="product-primary" onClick={onSignOut}>Sign in again</button>
        </div>
      ) : (
        <>
          {error && <div role="alert" ref={alert} tabIndex={-1} className="form-notice error">
            {error.message || "Could not update your volunteer profile."}
            {profile === undefined && <button className="product-secondary" onClick={() => perform("load", () => loadVolunteer(accessToken), "")}>Retry</button>}
          </div>}
          {profile !== undefined && (
            <div className="volunteer-layout">
              {!profile || editing ? (
                <VolunteerForm profile={profile} email={email} busy={Boolean(busy)} onSave={save} onCancel={() => changeMode(false)} />
              ) : (
                <section className="product-card volunteer-details">
                  <div className="volunteer-row">
                    <h2>Your details</h2>
                    <button className="product-secondary" disabled={Boolean(busy)} onClick={() => changeMode(true)}>Edit profile</button>
                  </div>
                  {!profile.full_name && <p>Select Edit profile to complete your registration details.</p>}
                  <dl>
                    <div><dt>Full name</dt><dd>{profile.full_name || "Not added"}</dd></div>
                    <div><dt>Account email</dt><dd>{email}</dd></div>
                    <div><dt>Phone number</dt><dd>{profile.phone || "Not added"}</dd></div>
                    <div><dt>Volunteer area</dt><dd>{profile.area || "Not added"}</dd></div>
                    <div className="volunteer-wide"><dt>Skills and interests</dt><dd>{profile.skills || "None added"}</dd></div>
                  </dl>
                </section>
              )}
              {profile ? <VolunteerStatus profile={profile} busy={editing ? "editing" : busy}
                onToggle={() => perform("toggle", () => setVolunteerAvailability(accessToken, !profile.is_available), "Availability saved.")}
                onRefresh={() => perform("refresh", () => loadVolunteer(accessToken), "Profile refreshed.")} /> : <RegistrationGuide />}
            </div>
          )}
        </>
      )}
    </main>
  );
}
