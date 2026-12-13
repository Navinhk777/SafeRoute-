import { useCallback, useEffect, useState } from "react";
import { loadPendingVolunteers, setVolunteerVerification } from "../api";

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "Date unavailable" : date.toLocaleString();
}

export default function AdminPage() {
  const [volunteers, setVolunteers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setVolunteers(await loadPendingVolunteers());
      setNotice("");
    } catch (error) {
      setNotice(error.message || "Could not load pending volunteer profiles.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function reviewVolunteer(userId, approve) {
    setBusyId(userId);
    setNotice("");
    try {
      await setVolunteerVerification(userId, approve, !approve);
      await refresh();
      setNotice(approve ? "Volunteer verified." : "Application rejected.");
    } catch (error) {
      setNotice(error.message || "Could not verify this volunteer.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <main className="product-page admin-page">
      <div className="page-intro">
        <div>
          <p className="product-eyebrow">ADMINISTRATION</p>
          <h1>Volunteer verification</h1>
          <p className="product-muted">Review opt-in volunteer registrations before allowing them to receive nearby assistance requests.</p>
        </div>
        <button className="product-secondary" onClick={refresh} disabled={loading}>↻ &nbsp;Refresh</button>
      </div>
      {notice && <p className="form-notice info" role="status">{notice}</p>}
      <section className="product-card admin-review-card">
        <div className="dashboard-section-title compact">
          <div><p className="product-eyebrow">REVIEW QUEUE</p><h2>Pending volunteers</h2></div>
          <span className="report-count">{volunteers.length} pending</span>
        </div>
        {loading ? <p className="product-muted">Loading volunteer registrations…</p> :
          volunteers.length === 0 ? <div className="product-empty"><strong>No pending volunteers</strong><p>New opt-in registrations will appear here.</p></div> :
          <div className="admin-volunteer-list">
            {volunteers.map((volunteer) => (
              <article className="admin-volunteer-row" key={volunteer.user_id}>
                <div>
                  <strong>{volunteer.full_name?.trim() || "Name missing"}</strong>
                  {volunteer.incomplete_fields?.length !== 0 && (
                    <span className="admin-incomplete">
                      Incomplete profile · Check {volunteer.incomplete_fields?.map(
                        field => field === "full_name" ? "full name" : field
                      ).join(", ") || "required details"}
                    </span>
                  )}
                  <span>Phone: {volunteer.phone?.trim() || "Missing"}</span>
                  <span>Area: {volunteer.area?.trim() || "Missing"}</span>
                  <span>Skills: {volunteer.skills?.trim() || "None listed"}</span>
                  <small>{volunteer.email || "Email not available"}</small>
                  <small>Registered: {formatDate(volunteer.created_at)}</small>
                  <small>Account reference: {volunteer.user_id.slice(0, 8)}…</small>
                </div>
                <button className="product-primary" disabled={busyId === volunteer.user_id || volunteer.incomplete_fields?.length !== 0} onClick={() => reviewVolunteer(volunteer.user_id, true)}>
                  {busyId === volunteer.user_id ? "Verifying…" : "Verify volunteer"}
                </button>
                <button className="product-secondary" disabled={busyId === volunteer.user_id}
                  onClick={() => reviewVolunteer(volunteer.user_id, false)}>Reject</button>
              </article>
            ))}
          </div>
        }
      </section>
      <p className="product-muted admin-safety-note">Only verify people after your team has completed its agreed identity and safety checks. Verification does not automatically make a volunteer available.</p>
    </main>
  );
}
