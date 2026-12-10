import { useRef, useState } from "react";
import MapView from "../MapView";
import { assessDarkSpot, createSafetyReport } from "../api";

function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "Recently" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export default function ReportsPage({ reports, reportTypes, typeError, onRetryTypes, onRefresh, onSaved }) {
  const mapRef = useRef(null);
  const [selectedType, setType] = useState("");
  const options = Object.entries(reportTypes);
  const type = Object.hasOwn(reportTypes, selectedType) ? selectedType : options[0]?.[0] || "";
  const [severity, setSeverity] = useState("3");
  const [description, setDescription] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [photo, setPhoto] = useState(null);
  const [assessment, setAssessment] = useState(null);
  const [notice, setNotice] = useState("");
  const [noticeType, setNoticeType] = useState("info");
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  function useMyLocation() {
    setNotice("");
    if (mapRef.current) {
      mapRef.current.findMe((_, coords) => {
        if (!coords) { setNoticeType("error"); setNotice("Could not get your location. Allow location access or enter coordinates."); return; }
        setLongitude(String(coords[0])); setLatitude(String(coords[1]));
        setNoticeType("success"); setNotice("Location added to the report.");
      });
      return;
    }
    setNoticeType("error"); setNotice("Map is still starting. Try again in a moment.");
  }

  async function runAssessment() {
    if (!photo) { setNoticeType("error"); setNotice("Choose a JPG, PNG, or WEBP photo first."); return; }
    if (photo.size > 8 * 1024 * 1024) { setNoticeType("error"); setNotice("Photo must be smaller than 8 MB."); return; }
    setPhotoBusy(true); setNotice(""); setAssessment(null);
    try {
      const result = await assessDarkSpot(photo);
      setAssessment(result);
      const detail = result.assessment || {};
      const observation = detail.recommendation || `Lighting: ${detail.lighting_level || "not rated"}; visibility: ${detail.street_visibility || "not rated"}.`;
      setDescription((current) => current ? `${current}\nPhoto observation: ${observation}` : `Photo observation: ${observation}`);
      if (detail.lighting_level === "very_poor") setSeverity("5");
      else if (detail.lighting_level === "poor") setSeverity("4");
      setNoticeType("success"); setNotice("Photo assessment complete. Review the observation and choose a community rating before saving.");
    } catch (error) { setNoticeType("error"); setNotice(error.message); }
    finally { setPhotoBusy(false); }
  }

  async function submit(event) {
    event.preventDefault();
    if (!type) return;
    if (type === "other" && !description.trim()) {
      setNoticeType("error"); setNotice("Describe what you noticed before submitting an Other report."); return;
    }
    const lat = Number(latitude), lon = Number(longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      setNoticeType("error"); setNotice("Add a valid location before submitting this report."); return;
    }
    setBusy(true); setNotice("");
    try {
      await createSafetyReport({ report_type: type, description: description.trim() || null, latitude: lat, longitude: lon, severity: Number(severity) });
      setDescription(""); setLatitude(""); setLongitude(""); setPhoto(null); setAssessment(null);
      const picker = document.getElementById("report-photo"); if (picker) picker.value = "";
      await onSaved();
      setNoticeType("success"); setNotice("Report saved. Thank you for sharing a visible street observation.");
    } catch (error) { setNoticeType("error"); setNotice(error.message); }
    finally { setBusy(false); }
  }

  return <main className="product-page reports-page">
    <div className="page-intro"><div><p className="product-eyebrow">COMMUNITY MAP</p><h1>Small observations matter.</h1><p className="product-muted">See shared street reports and add an observation from your journey.</p></div><button className="product-secondary" onClick={onRefresh}>↻ &nbsp;Refresh map</button></div>
    <div className="reports-layout">
      <section className="product-card public-map-card"><div className="map-card-heading"><div><p className="product-eyebrow">BENGALURU</p><h2>Community observations</h2></div><span className="report-count">{reports.length} reports</span></div><div className="public-report-map"><MapView ref={mapRef} communityReports={reports} /></div><p className="report-map-caption"><i /> Markers show community observations, not confirmed hazards. Tap a marker for its report details.</p></section>
      <section className="product-card report-form-card"><div className="map-card-heading"><div><p className="product-eyebrow">ADD AN OBSERVATION</p><h2>Share a report</h2></div><span className="form-step">01</span></div>
        <form className="community-form" onSubmit={submit}>
          <label>What did you notice?<select required disabled={!type} value={type} onChange={(event) => setType(event.target.value)}>
            {!type && <option value="">{typeError ? "Report types unavailable" : "Loading report types…"}</option>}
            {options.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select></label>
          {typeError && <div role="status">{typeError} <button type="button" className="product-text-button" onClick={onRetryTypes}>Retry</button></div>}
          <label>Community rating <small>1 = low concern · 5 = higher concern</small><select value={severity} onChange={(event) => setSeverity(event.target.value)}>{[1,2,3,4,5].map((value) => <option value={value} key={value}>{value} / 5</option>)}</select></label>
          <div className="location-fields"><div><label htmlFor="report-lat">Latitude</label><input id="report-lat" type="number" step="any" min="-90" max="90" value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="12.9716" /></div><div><label htmlFor="report-lon">Longitude</label><input id="report-lon" type="number" step="any" min="-180" max="180" value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="77.5946" /></div></div>
          <button type="button" className="location-action" onClick={useMyLocation}>⌖ &nbsp;Use my current location</button>
          <label>Photo for visible lighting assessment<input id="report-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { setPhoto(event.target.files?.[0] || null); setAssessment(null); }} /><small>Optional, JPG/PNG/WEBP up to 8 MB. The photo is assessed in memory and is not saved with the report.</small></label>
          {photo && <button type="button" className="product-secondary photo-button" disabled={photoBusy} onClick={runAssessment}>{photoBusy ? "Assessing photo…" : "Assess visible lighting"}</button>}
          {assessment && <div className="assessment-result"><strong>{assessment.assessment?.lighting_level?.replaceAll("_", " ") || "Photo assessment"} lighting</strong><span>{assessment.assessment?.street_visibility || "Visibility not rated"} visibility</span><p>{assessment.assessment?.recommendation}</p><small>{assessment.disclaimer}</small></div>}
          <label>Short description{type === "other" && " (required)"}<textarea required={type === "other"} rows="3" maxLength="500" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe visible street conditions. Avoid identifying people." /></label>
          {notice && <p className={`form-notice ${noticeType}`} role="status">{notice}</p>}
          <button className="product-primary full-width" disabled={busy || !type}>{busy ? "Saving report…" : "Add to community map"}</button>
        </form>
      </section>
    </div>
    <section className="product-card recent-community"><div className="dashboard-section-title compact"><div><p className="product-eyebrow">LATEST COMMUNITY NOTES</p><h2>Recent reports</h2></div><button className="product-text-button" onClick={onRefresh}>Refresh</button></div>{reports.length ? <div className="community-report-grid">{reports.slice(0, 8).map((report) => <article key={report.id} className="community-report-card"><div><span>{report.typeLabel}</span><b>{report.severity}/5</b></div><p>{report.description || "No description provided."}</p><time>{dateLabel(report.created_at)}</time></article>)}</div> : <div className="product-empty"><span>◎</span><strong>No reports yet</strong><p>Be the first to share a visible street observation.</p></div>}</section>
  </main>;
}
