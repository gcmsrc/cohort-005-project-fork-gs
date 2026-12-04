// PROTOTYPE — throwaway FCM service worker for the Knock spike (wayfinder ticket #8).
// Firebase config arrives via the registration URL's ?config= so nothing is hard-coded.
importScripts("https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js");

const config = JSON.parse(new URL(self.location.href).searchParams.get("config") || "{}");
firebase.initializeApp(config);
const messaging = firebase.messaging();

// FCM shows `notification` payloads itself; this covers data-only messages.
messaging.onBackgroundMessage((payload) => {
  if (payload.notification) return;
  const data = payload.data || {};
  self.registration.showNotification(data.title || "Cadence (prototype)", {
    body: data.body || JSON.stringify(data),
  });
});
