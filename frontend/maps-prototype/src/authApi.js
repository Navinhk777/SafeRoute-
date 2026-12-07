const BACKEND = import.meta.env.VITE_BACKEND_URL || "http://localhost:8000";

async function sendCredentials(action, email, password) {
  const response = await fetch(`${BACKEND}/auth/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = result.detail || result.msg || "Authentication failed";
    throw new Error(typeof detail === "string" ? detail : "Check the email and password fields");
  }
  return result;
}

// The caller owns session handling; this module never stores tokens.
export function register(email, password) {
  return sendCredentials("register", email, password);
}

export function login(email, password) {
  return sendCredentials("login", email, password);
}
