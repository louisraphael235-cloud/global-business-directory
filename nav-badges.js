import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, collection, query, where, limit, onSnapshot } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",
  authDomain: "global-business-director-7b2ee.firebaseapp.com",
  projectId: "global-business-director-7b2ee",
  storageBucket: "global-business-director-7b2ee.firebasestorage.app",
  messagingSenderId: "733831199717",
  appId: "1:733831199717:web:c63e396c42e1983373cd0c"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const readKey = uid => "gbd-notification-read-" + uid;
let currentUid = null;
let readIds = new Set();
let follows = [], conversations = [], posts = [], businesses = [];
let commentsByPost = {};
let stops = [];
let commentStops = [];
let businessFollowStops = [];
let businessFollows = {};
let navReady = false;

const style = document.createElement("style");
style.id = "gbd-live-nav-badge-styles";
style.textContent = `
.gbd-mobile-nav a{position:relative}
.gbd-mobile-nav a[aria-current="page"]{color:#493078!important}
.gbd-mobile-nav a .gbd-nav-icon{font-size:19px;line-height:1.2}
.gbd-mobile-unread-badge{position:absolute;top:2px;left:calc(50% + 5px);min-width:18px;height:18px;padding:0 4px;display:grid;place-items:center;border:2px solid #fff;border-radius:999px;background:#E53935;color:#fff;font:700 10px/1 Arial,sans-serif;box-sizing:border-box;z-index:2}
body[data-theme="dark"] .gbd-mobile-unread-badge{border-color:#1B1D28}
@media(max-width:380px){.gbd-mobile-unread-badge{top:1px;left:calc(50% + 3px)}}
`;
document.head.append(style);

function cleanup(list) { list.splice(0).forEach(stop => { try { stop(); } catch {} }); }
function timestampValue(value) { return value?.toMillis?.() || 0; }
function loadReadIds() {
  try { readIds = new Set(JSON.parse(localStorage.getItem(readKey(currentUid)) || "[]")); }
  catch { readIds = new Set(); }
}
function navLinkByHref(nav, file) {
  return [...nav.querySelectorAll("a")].find(a => {
    try { return new URL(a.href, location.href).pathname.split("/").pop() === file; }
    catch { return false; }
  });
}
function buildMobileNavigation() {
  let nav = document.querySelector(".gbd-mobile-nav");
  if (!nav) {
    nav = document.createElement("nav");
    nav.className = "gbd-mobile-nav";
    document.body.append(nav);
  }
  nav.setAttribute("aria-label", "Main navigation");
  const page = location.pathname.split("/").pop() || "index.html";
  const items = [
    { href: "home.html", label: "Home", icon: "⌂", match: ["home.html"] },
    { href: "members.html", label: "Discover", icon: "◎", match: ["members.html", "public-member.html", "member-connections.html"] },
    { href: "index.html", label: "Directory", icon: "▦", match: ["index.html", "businesses.html", "business.html"] },
    { href: "messages.html", label: "Messages", icon: "✉", match: ["messages.html"] },
    { href: "member.html", label: "Profile", icon: "●", match: ["member.html"] },
    { href: "notifications.html", label: "Notifications", icon: "♧", match: ["notifications.html"] },
    { href: "settings.html", label: "Settings", icon: "⚙", match: ["settings.html"] }
  ];
  nav.replaceChildren();
  for (const item of items) {
    const link = document.createElement("a");
    link.href = item.href;
    link.setAttribute("aria-label", item.label);
    const icon = document.createElement("span");
    icon.className = "gbd-nav-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = item.icon;
    const label = document.createElement("span");
    label.textContent = item.label;
    link.append(icon, label);
    if (item.match.includes(page)) link.setAttribute("aria-current", "page");
    nav.append(link);
  }
  return nav;
}
function setBadge(link, count, label) {
  if (!link) return;
  let badge = link.querySelector(".gbd-mobile-unread-badge");
  if (count > 0) {
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "gbd-mobile-unread-badge";
      badge.setAttribute("aria-hidden", "true");
      link.append(badge);
    }
    badge.textContent = count > 99 ? "99+" : String(count);
    link.setAttribute("aria-label", label + ", " + count + " unread");
    link.title = count + " unread " + label.toLowerCase();
  } else {
    badge?.remove();
    link.setAttribute("aria-label", label);
    link.removeAttribute("title");
  }
}
function renderBadges() {
  if (!currentUid) return;
  const nav = buildMobileNavigation();
  const messagesLink = navLinkByHref(nav, "messages.html");
  const notificationsLink = navLinkByHref(nav, "notifications.html");
  const messageCount = conversations
    .filter(c => !(c.archivedBy || []).includes(currentUid))
    .reduce((sum, c) => sum + Math.max(0, Number(c.unreadCounts?.[currentUid] || 0)), 0);

  const activityIds = new Set();
  for (const f of follows) {
    const d = f.data();
    if (d.followerId && d.followerId !== currentUid) activityIds.add("follow:" + f.id);
  }
  for (const p of posts) {
    const d = p.data();
    const likes = Array.isArray(d.likes) ? d.likes : [];
    for (const uid of likes.filter(uid => uid && uid !== currentUid).slice(0, 15)) {
      activityIds.add("like:" + p.id + ":" + uid);
    }
    for (const comment of commentsByPost[p.id] || []) {
      const item = comment.data();
      if (item.authorId && item.authorId !== currentUid) activityIds.add("comment:" + p.id + ":" + comment.id);
    }
  }
  for (const business of businesses) {
    for (const f of businessFollows[business.id] || []) {
      const d = f.data();
      if (d.followerId && d.followerId !== currentUid) activityIds.add("business-follow:" + f.id);
    }
  }
  let notificationCount = 0;
  for (const id of activityIds) if (!readIds.has(id)) notificationCount++;
  setBadge(messagesLink, messageCount, "Messages");
  setBadge(notificationsLink, notificationCount, "Notifications");
}
function stopAll() {
  cleanup(stops);
  cleanup(commentStops);
  cleanup(businessFollowStops);
  follows = []; conversations = []; posts = []; businesses = [];
  commentsByPost = {}; businessFollows = {};
}
function watch(q, callback, target = stops) {
  target.push(onSnapshot(q, callback, error => console.warn("GBD navigation badge sync failed:", error)));
}
function startWatchers(user) {
  stopAll();
  currentUid = user.uid;
  loadReadIds();
  watch(query(collection(db, "follows"), where("targetId", "==", user.uid), where("targetType", "==", "user")), snap => {
    follows = snap.docs; renderBadges();
  });
  watch(query(collection(db, "conversations"), where("participants", "array-contains", user.uid)), snap => {
    conversations = snap.docs; renderBadges();
  });
  watch(query(collection(db, "posts"), where("authorId", "==", user.uid), limit(25)), snap => {
    cleanup(commentStops);
    posts = snap.docs;
    commentsByPost = {};
    for (const post of posts) {
      watch(collection(db, "posts", post.id, "comments"), commentSnap => {
        commentsByPost[post.id] = commentSnap.docs;
        renderBadges();
      }, commentStops);
    }
    renderBadges();
  });
  watch(query(collection(db, "businesses"), where("ownerId", "==", user.uid)), snap => {
    cleanup(businessFollowStops);
    businesses = snap.docs;
    businessFollows = {};
    for (const business of businesses) {
      watch(query(collection(db, "follows"), where("targetId", "==", business.id), where("targetType", "==", "business")), followSnap => {
        businessFollows[business.id] = followSnap.docs;
        renderBadges();
      }, businessFollowStops);
    }
    renderBadges();
  });
  renderBadges();
}
function refreshReadState() { if (!currentUid) return; loadReadIds(); renderBadges(); }
window.addEventListener("storage", event => {
  if (currentUid && event.key === readKey(currentUid)) refreshReadState();
});
window.addEventListener("gbd-notification-read-state-change", refreshReadState);
document.addEventListener("DOMContentLoaded", () => { buildMobileNavigation(); renderBadges(); });
if (document.querySelector(".gbd-mobile-nav")) buildMobileNavigation();
onAuthStateChanged(auth, user => {
  if (!user) {
    currentUid = null;
    stopAll();
    document.querySelectorAll(".gbd-mobile-unread-badge").forEach(node => node.remove());
    return;
  }
  // The Notifications page already runs its own live activity listeners.
  // Avoid starting a second overlapping set of Firestore listeners there.
  if (location.pathname.split("/").pop() !== "notifications.html") startWatchers(user);
});
