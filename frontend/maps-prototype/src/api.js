const BACKEND = (import.meta.env.VITE_BACKEND_URL || "http://localhost:8000").replace(/\/$/, "");

export async function apiFetch(path, options = {}, token = localStorage.getItem("saferoute.accessToken")) {
  const headers = new Headers(options.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response;
  try {
    response = await fetch(`${BACKEND}${path}`, { ...options, headers });
  } catch {
    throw new Error("Could not reach SafeRoute FastAPI. Check the backend address and make sure the server is running.");
  }
  const result = await response.json().catch(() => {
    if (response.ok) throw new Error("SafeRoute returned an invalid response. Please try again.");
    return {};
  });
  if (!response.ok) {
    let detail = result?.detail || result?.msg || result?.message || `Request failed (${response.status})`;
    if (Array.isArray(detail)) detail = detail.map((item) => item.msg).filter(Boolean).join("; ");
    const error = new Error(typeof detail === "string" ? detail : "Please check the form and try again.");
    error.status = response.status;
    throw error;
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
export const updateVolunteerAvailability = (is_available, location = null, token) => apiFetch("/volunteer/availability", {
  method: "PUT",
  body: JSON.stringify({
    is_available,
    ...(is_available && location ? location : {}),
  }),
}, token);


export const checkAdminAccess = () => apiFetch("/admin/me");
export const loadPendingVolunteers = () => apiFetch("/admin/volunteers/pending");
export const setVolunteerVerification = (userId, is_verified, reject = false) => apiFetch(
  `/admin/volunteers/${encodeURIComponent(userId)}/verification`,
  { method: "PUT", body: JSON.stringify({ is_verified, reject }) }
);

export function getCurrentLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location is not available in this browser."));
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      (error) => reject(new Error(error.code === 1 ? "Allow location access to continue." : "Could not get your current location. Try again.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

// Bind profile requests to the account that opened the form.
export async function loadVolunteer(token) {
  const profile = await apiFetch("/volunteer/me", { cache: "no-store" }, token);
  if (typeof profile?.registered !== "boolean") throw new Error("Could not read your volunteer profile.");
  return profile.registered ? profile : null;
}

export const registerVolunteer = (token, details) =>
  apiFetch("/volunteer/me", { method: "POST", body: JSON.stringify(details) }, token);
export const updateVolunteer = (token, details) =>
  apiFetch("/volunteer/me", { method: "PUT", body: JSON.stringify(details) }, token);

export async function setVolunteerAvailability(token, available) {
  const location = available ? await getCurrentLocation() : null;
  if (localStorage.getItem("saferoute.accessToken") !== token) throw new Error("Account changed. Sign in again.");
  return updateVolunteerAvailability(available, location, token);
}
