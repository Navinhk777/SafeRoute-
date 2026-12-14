import { useCallback, useEffect, useRef, useState } from "react";
import {
  acceptAssistanceRequest,
  cancelAssistanceRequest,
  completeAssistanceRequest,
  createAssistanceRequest,
  loadMyAssistanceRequests,
  loadOpenAssistanceRequests,
  loadVolunteerProfile,
  updateVolunteerAvailability,
  markAssistanceUnsuccessful,
  updateAssistanceLocation,
} from "../api";

function currentUserId() {
  try {
    const token = localStorage.getItem("saferoute.accessToken");
    if (!token) return "";
    const encoded = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(encoded)).sub || "";
  } catch {
    return "";
  }
}

function when(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "Recently" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function responseWindow(value) {
  const remaining = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(remaining) || remaining <= 0) return "less than a minute";
  const minutes = Math.ceil(remaining / 60000);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

function directionsUrl(latitude, longitude) {
  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=walking`;
}

function getCurrentLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location is not available in this browser."));
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      (error) => reject(new Error(error.code === 1 ? "Allow location access to continue." : "Could not get your current location. Try again.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

export default function AssistancePage({ demoMode = false }) {
  const [myRequests, setMyRequests] = useState([]);
  const [openRequests, setOpenRequests] = useState([]);
  const [volunteerProfile, setVolunteerProfile] = useState(undefined);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState(() => (
    typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported"
  ));
  const [message, setMessage] = useState("I need assistance");
  const [volunteerName, setVolunteerName] = useState("");
  const [volunteerPhone, setVolunteerPhone] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeType, setNoticeType] = useState("info");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const watchId = useRef(null);
  const sendingLocation = useRef(false);
  const lastLocationSentAt = useRef(0);
  const previousMyRequestStatuses = useRef(new Map());
  const userId = currentUserId();

  const refresh = useCallback(async () => {
    if (!localStorage.getItem("saferoute.accessToken")) return;
    try {
      const [mine, open, profile] = await Promise.all([
        loadMyAssistanceRequests(),
        loadOpenAssistanceRequests(),
        loadVolunteerProfile(),
      ]);
      setMyRequests(mine);
      setOpenRequests(open);
      setVolunteerProfile(profile);
      setNotice("");
    } catch (error) {
      setNoticeType("error");
      setNotice(error.message || "Could not load assistance requests.");
    }
  }, []);

  useEffect(() => {
    if (demoMode) return undefined;
    refresh();
    const timer = window.setInterval(refresh, 6000);
    return () => window.clearInterval(timer);
  }, [demoMode, refresh]);

  useEffect(() => {
    const previousStatuses = previousMyRequestStatuses.current;
    for (const item of myRequests) {
      if (item.requester_id !== userId) continue;
      if (previousStatuses.get(item.id) === "open" && item.status === "unsuccessful") {
        const messageText = "No volunteer accepted within the response window. Your assistance request expired; you can create another request.";
        setNoticeType("error");
        setNotice(messageText);
      }
    }
    previousMyRequestStatuses.current = new Map(
      myRequests.filter((item) => item.requester_id === userId).map((item) => [item.id, item.status])
    );
  }, [myRequests, notificationPermission, userId]);

  useEffect(() => () => {
    if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current);
  }, []);

  const myActiveRequest = myRequests.find((item) => item.requester_id === userId && ["open", "accepted"].includes(item.status));
  const acceptedVolunteerRequest = myRequests.find((item) => item.accepted_volunteer_id === userId && item.status === "accepted");


  async function changeAvailability(nextValue) {
    setAvailabilityBusy(true);
    setNotice("");
    try {
      let location = null;
      if (nextValue) {
        location = await getCurrentLocation();
      }
      const profile = await updateVolunteerAvailability(nextValue, location);
      setVolunteerProfile(profile);
      setNoticeType("success");
      setNotice(nextValue ? "You are now marked as available for nearby assistance requests." : "You are now unavailable and will not receive new assistance opportunities.");
      await refresh();
    } catch (error) {
      setNoticeType("error");
      setNotice(error.message || "Could not update volunteer availability.");
    } finally {
      setAvailabilityBusy(false);
    }
  }

  async function enableNotifications() {
    if (!("Notification" in window)) {
      setNotificationPermission("unsupported");
      return;
    }
    try {
      setNotificationPermission(await Notification.requestPermission());
    } catch {
      setNotificationPermission("denied");
    }
  }

  async function requestHelp(event) {
    event.preventDefault();
    if (myActiveRequest) return;
    setBusy(true);
    setNotice("");
    try {
      const location = await getCurrentLocation();
      await createAssistanceRequest({ ...location, requester_message: message.trim() || "I need assistance" });
      setNoticeType("success");
      setNotice("Assistance request sent to verified, available volunteers nearby. Keep SafeRoute open for status updates.");
      await refresh();
    } catch (error) {
      setNoticeType("error");
      setNotice(error.message || "Could not create the assistance request.");
    } finally {
      setBusy(false);
    }
  }

  async function accept(id) {
    setBusyId(id);
    setNotice("");
    try {
      await acceptAssistanceRequest(id, { volunteer_name: volunteerName, volunteer_phone: volunteerPhone });
      setNoticeType("success");
      setNotice("You accepted the request. The requester can now see your name and phone number.");
      await refresh();
    } catch (error) {
      setNoticeType("error");
      setNotice(error.message || "Could not accept this request.");
    } finally {
      setBusyId(null);
    }
  }

  async function changeStatus(id, action) {
    setBusyId(id);
    setNotice("");
    try {
      if (action === "cancel") await cancelAssistanceRequest(id);
      if (action === "complete") await completeAssistanceRequest(id);
      if (action === "unsuccessful") await markAssistanceUnsuccessful(id);
      setNoticeType("success");
      setNotice(action === "cancel" ? "Request cancelled." : action === "complete" ? "Assistance marked completed." : "Request marked unsuccessful; the requester can see the update.");
      await refresh();
    } catch (error) {
      setNoticeType("error");
      setNotice(error.message || "Could not update this request.");
    } finally {
      setBusyId(null);
    }
  }

  async function stopSharing(requestId, quiet = false) {
    if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current);
    watchId.current = null;
    try {
      await updateAssistanceLocation(requestId, { consent: false });
      if (!quiet) {
        setNoticeType("info");
        setNotice("Volunteer location sharing stopped and the last shared location was removed.");
      }
      await refresh();
    } catch (error) {
      if (!quiet) {
        setNoticeType("error");
        setNotice(error.message || "Could not stop location sharing on the server.");
      }
    }
  }

  async function startSharing(requestId) {
    if (!navigator.geolocation) {
      setNoticeType("error");
      setNotice("Location is not available in this browser.");
      return;
    }
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    sendingLocation.current = false;
    lastLocationSentAt.current = 0;
    setNoticeType("info");
    setNotice("Waiting for your location permission…");
    watchId.current = navigator.geolocation.watchPosition(
      async (position) => {
        const now = Date.now();
        // Location can update every few seconds; cap database writes to one per 15 seconds.
        if (sendingLocation.current || now - lastLocationSentAt.current < 15000) return;
        sendingLocation.current = true;
        try {
          await updateAssistanceLocation(requestId, {
            consent: true,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
          lastLocationSentAt.current = now;
          setNoticeType("success");
          setNotice("Live location is being shared with the person who requested help. Use Stop sharing to revoke consent.");
          await refresh();
        } catch (error) {
          setNoticeType("error");
          setNotice(error.message || "Could not share your location.");
          if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
          watchId.current = null;
        } finally {
          sendingLocation.current = false;
        }
      },
      (error) => {
        setNoticeType("error");
        setNotice(error.code === 1 ? "Location permission was denied; no location was shared." : "Could not get a location fix.");
        if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
        watchId.current = null;
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }

  if (demoMode || !userId) return <main className="product-page assistance-page"><div className="page-intro"><div><p className="product-eyebrow">COMMUNITY HELP</p><h1>Assistance tracking</h1><p className="product-muted">Sign in with a SafeRoute account to create or accept a help request.</p></div></div><section className="product-card assistance-note"><strong>Account required</strong><p>Assistance requests share precise coordinates with signed-in volunteers. Sign in before using this feature.</p></section></main>;

  return <main className="product-page assistance-page">
    <div className="page-intro"><div><p className="product-eyebrow">COMMUNITY HELP</p><h1>Assistance tracking</h1><p className="product-muted">Request help or volunteer to assist someone nearby. Keep the app open for status updates.</p></div><button className="product-secondary" onClick={refresh}>↻ &nbsp;Refresh</button></div>
    {notice && <p className={`form-notice ${noticeType}`} role="status" aria-live="polite">{notice}</p>}

    {!myActiveRequest && !acceptedVolunteerRequest && <section className="product-card assistance-request-card">
      <p className="product-eyebrow">NEED HELP?</p><h2>Create an assistance request</h2>
      <p className="product-muted">Your current Bengaluru coordinates will be shared with signed-in users who volunteer. You can cancel an open or accepted request at any time.</p>
      <form className="assistance-request-form" onSubmit={requestHelp}>
        <label>Short message<input value={message} onChange={(event) => setMessage(event.target.value)} maxLength={300} required /></label>
        <button className="product-primary" disabled={busy}>{busy ? "Getting location…" : "Request assistance"}</button>
      </form>
    </section>}

    {(myActiveRequest || acceptedVolunteerRequest) && <section className="product-card assistance-active-card">
      <div className="dashboard-section-title compact"><div><p className="product-eyebrow">ACTIVE REQUEST</p><h2>{myActiveRequest ? "Your request" : "You’re assisting"}</h2></div><span className={`assistance-status status-${(myActiveRequest || acceptedVolunteerRequest).status}`}>{(myActiveRequest || acceptedVolunteerRequest).status}</span></div>
      <p>{(myActiveRequest || acceptedVolunteerRequest).requester_message}</p>
      {myActiveRequest?.status === "open" && <p className="product-muted">Waiting for a volunteer to accept. This request expires {when(myActiveRequest.expires_at)} if no one responds.</p>}
      {myActiveRequest?.status === "accepted" && <div className="assistance-person"><strong>{myActiveRequest.volunteer_name}</strong><span>{myActiveRequest.volunteer_phone}</span><p>Your volunteer accepted at {when(myActiveRequest.updated_at)}.</p>
        {myActiveRequest.volunteer_location_shared && myActiveRequest.volunteer_latitude != null && <><span>Shared location: {myActiveRequest.volunteer_latitude.toFixed(5)}, {myActiveRequest.volunteer_longitude.toFixed(5)}</span><a className="product-primary assistance-link" href={directionsUrl(myActiveRequest.volunteer_latitude, myActiveRequest.volunteer_longitude)} target="_blank" rel="noreferrer">Open navigation to volunteer ↗</a></>}
        {!myActiveRequest.volunteer_location_shared && <p className="product-muted">Volunteer location is not being shared. You can contact them using the details above.</p>}
      </div>}
      {acceptedVolunteerRequest && <div className="assistance-person"><strong>Requester’s location</strong><span>{acceptedVolunteerRequest.latitude.toFixed(5)}, {acceptedVolunteerRequest.longitude.toFixed(5)}</span><a className="product-primary assistance-link" href={directionsUrl(acceptedVolunteerRequest.latitude, acceptedVolunteerRequest.longitude)} target="_blank" rel="noreferrer">Navigate to requester ↗</a>
        {acceptedVolunteerRequest.volunteer_location_shared ? <button className="product-secondary" onClick={() => stopSharing(acceptedVolunteerRequest.id)}>Stop sharing live location</button> : <button className="product-secondary" onClick={() => startSharing(acceptedVolunteerRequest.id)}>Share my live location (consent)</button>}
        <div className="assistance-actions"><button className="product-primary" disabled={busyId === acceptedVolunteerRequest.id} onClick={() => changeStatus(acceptedVolunteerRequest.id, "complete")}>Mark completed</button><button className="product-secondary" disabled={busyId === acceptedVolunteerRequest.id} onClick={() => changeStatus(acceptedVolunteerRequest.id, "unsuccessful")}>Mark unsuccessful</button></div>
      </div>}
      {myActiveRequest && <button className="product-secondary assistance-cancel" disabled={busyId === myActiveRequest.id} onClick={() => changeStatus(myActiveRequest.id, "cancel")}>Cancel request</button>}
    </section>}


    <section className="product-card volunteer-management-card">
      <div className="dashboard-section-title compact">
        <div><p className="product-eyebrow">VOLUNTEER PROFILE</p><h2>Availability management</h2></div>
        {volunteerProfile?.registered && <span className={`assistance-status ${volunteerProfile.is_available ? "status-accepted" : ""}`}>{volunteerProfile.is_available ? "Available" : "Unavailable"}</span>}
      </div>
      {volunteerProfile === undefined ? <p className="product-muted">Checking your volunteer registration…</p> :
        !volunteerProfile?.registered ? <p className="product-muted">You are not registered as a SafeRoute volunteer. To join, sign out and create an account with the volunteer registration option selected.</p> :
        !volunteerProfile.is_verified ? <div className="volunteer-verification-note"><strong>Verification pending</strong><p>Your volunteer profile is registered, but it has not been verified yet. Availability will remain OFF until SafeRoute verifies your profile. You can still use SafeRoute to request help.</p></div> :
        <div className="volunteer-availability-control">
          <div><strong>{volunteerProfile.is_available ? "You can receive new assistance opportunities" : "You are not receiving new assistance opportunities"}</strong><p className="product-muted">Turn availability on only when you are willing and able to help someone nearby.</p>
            {notificationPermission === "default" && <button className="product-secondary" type="button" onClick={enableNotifications}>Enable SOS notifications</button>}
            {notificationPermission === "granted" && <p className="product-muted">Browser SOS notifications are enabled while SafeRoute is open and your volunteer profile is available.</p>}
            {notificationPermission === "denied" && <p className="product-muted">Browser notifications are blocked. Keep this page open to see new requests in the list.</p>}
            {notificationPermission === "unsupported" && <p className="product-muted">This browser does not support notifications. New requests appear in the list while this page is open.</p>}
          </div>
          <button className={volunteerProfile.is_available ? "product-secondary" : "product-primary"} disabled={availabilityBusy} onClick={() => changeAvailability(!volunteerProfile.is_available)}>{availabilityBusy ? "Updating…" : volunteerProfile.is_available ? "Go unavailable" : "Go available"}</button>
        </div>
      }
    </section>

    <section className="assistance-volunteer-section"><div className="dashboard-section-title"><div><p className="product-eyebrow">VOLUNTEER</p><h2>Requests needing help</h2></div><span className="report-count">{openRequests.length} open</span></div>
      {openRequests.length > 0 && <div className="product-card volunteer-profile"><strong>Volunteer details shown to the requester when you accept</strong><div><label>Your name<input value={volunteerName} onChange={(event) => setVolunteerName(event.target.value)} maxLength={80} placeholder="Name" /></label><label>Phone number<input value={volunteerPhone} onChange={(event) => setVolunteerPhone(event.target.value)} type="tel" maxLength={24} placeholder="+91 …" /></label></div></div>}
      <div className="assistance-open-list">{openRequests.length ? openRequests.map((item) => <article className="product-card assistance-open-card" key={item.id}><div className="dashboard-section-title compact"><div><p className="product-eyebrow">OPEN REQUEST · {when(item.created_at)}</p><h3>{item.requester_message}</h3></div><span>⌖</span></div><p className="product-muted">About {item.distance_km} km away · expires in {responseWindow(item.expires_at)}. The requester’s exact location is shared after you accept.</p><button className="product-primary full-width" disabled={busyId === item.id || !volunteerName.trim() || volunteerPhone.replace(/\D/g, "").length < 8} onClick={() => accept(item.id)}>{busyId === item.id ? "Accepting…" : "Accept request"}</button></article>) : <div className="product-card product-empty"><span>♡</span><strong>No open assistance requests</strong><p>New requests will appear here while this page is open.</p></div>}</div>
    </section>

    <section className="product-card assistance-history"><div className="dashboard-section-title compact"><div><p className="product-eyebrow">RECENT ACTIVITY</p><h2>Assistance history</h2></div></div>{myRequests.length ? <div className="assistance-history-list">{myRequests.slice(0, 8).map((item) => <article key={item.id}><span className={`assistance-status status-${item.status}`}>{item.status}</span><div><strong>{item.requester_id === userId ? "Your request" : `Request for ${item.volunteer_name || "someone nearby"}`}</strong><small>{item.requester_message} · {when(item.updated_at)}</small></div></article>)}</div> : <p className="product-muted">No assistance activity yet.</p>}</section>
  </main>;
}
