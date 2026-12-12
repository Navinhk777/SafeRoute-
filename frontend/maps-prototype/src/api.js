const BACKEND = (import.meta.env.VITE_BACKEND_URL || "http://localhost:8000").replace(/\/$/, "");

export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = localStorage.getItem("saferoute.accessToken");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response;
  try {
    response = await fetch(`${BACKEND}${path}`, { ...options, headers });
  } catch {
    throw new Error("Could not reach SafeRoute FastAPI. Check the backend address and make sure the server is running.");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    let detail = result.detail || result.msg || result.message || `Request failed (${response.status})`;
    if (Array.isArray(detail)) detail = detail.map((item) => item.msg).filter(Boolean).join("; ");
    throw new Error(typeof detail === "string" ? detail : "Please check the form and try again.");
  }
  return result;
}

export const loadReportTypes = () => apiFetch("/safety-reports/types");
export const loadSafetyReports = () => apiFetch("/safety-reports/?skip=0&limit=100");
export const createSafetyReport = (report) => apiFetch("/safety-reports/", { method: "POST", body: JSON.stringify(report) });
export function assessDarkSpot(file) {
  const data = new FormData();
  data.append("file", file);
  return apiFetch("/assess-dark-spot", { method: "POST", body: data });
}

export const createAssistanceRequest = (request) => apiFetch("/assistance/", { method: "POST", body: JSON.stringify(request) });
export const loadOpenAssistanceRequests = () => apiFetch("/assistance/open");
export const loadMyAssistanceRequests = () => apiFetch("/assistance/mine");
export const acceptAssistanceRequest = (id, volunteer) => apiFetch(`/assistance/${id}/accept`, { method: "POST", body: JSON.stringify(volunteer) });
export const updateAssistanceLocation = (id, location) => apiFetch(`/assistance/${id}/location`, { method: "PUT", body: JSON.stringify(location) });
export const completeAssistanceRequest = (id) => apiFetch(`/assistance/${id}/complete`, { method: "POST" });
export const cancelAssistanceRequest = (id) => apiFetch(`/assistance/${id}/cancel`, { method: "POST" });
export const markAssistanceUnsuccessful = (id) => apiFetch(`/assistance/${id}/unsuccessful`, { method: "POST" });

export const loadVolunteerProfile = () => apiFetch("/volunteer/me");
export const updateVolunteerAvailability = (is_available, location = null) => apiFetch("/volunteer/availability", {
  method: "PUT",
  body: JSON.stringify({
    is_available,
    ...(is_available && location ? location : {}),
  }),
});

 
export const checkAdminAccess = () => apiFetch("/admin/me");
export const loadPendingVolunteers = () => apiFetch("/admin/volunteers/pending");
export const setVolunteerVerification = (userId, is_verified) => apiFetch(
  `/admin/volunteers/${encodeURIComponent(userId)}/verification`,
  { method: "PUT", body: JSON.stringify({ is_verified }) }
);
