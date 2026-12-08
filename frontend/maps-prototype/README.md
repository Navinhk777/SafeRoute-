# SafeRoute frontend

The React + Vite frontend connects to the SafeRoute FastAPI backend.

## Setup

1. Copy `.env.example` to `.env.local` in `frontend/maps-prototype`.
2. Set `VITE_BACKEND_URL` to the FastAPI origin (defaults to `http://localhost:8000`).
3. Add your own OpenRouteService key as `VITE_ORS_KEY` for geocoding and walking routes.
4. From `frontend/maps-prototype`, run `npm install` and `npm run dev`.

## Included flows

- Email/password sign in and account creation through `POST /auth/login` and `POST /auth/register`.
- Dashboard and navigation to route planning and community reports.
- Existing route comparison, community-backed route estimates, route following, check-ins, SOS, and trusted contacts.
- Community map and report submission through `GET/POST /safety-reports/`.
- Optional photo assessment through `POST /assess-dark-spot`. The photo is sent for analysis only and is not stored with the report.

The FastAPI server must allow the Vite origin in CORS and be configured with its Supabase and Gemini settings. Reports and route scores are estimates, not confirmed hazards or guarantees of safety. SOS opens prepared WhatsApp/SMS links; the user still taps send.
