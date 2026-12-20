/* GBD shared theme loader. Firestore is authoritative; local storage prevents a flash. */
(()=>{"use strict";
const KEY="gbd-theme",VALID=new Set(["purple-black","white","purple-white"]);
function normalize(v){if(VALID.has(v))return v;if(v==="dark")return"purple-black";if(v==="light")return"white";if(v==="brand")return"purple-white";return"white"}
function readLocal(){try{return localStorage.getItem(KEY)||"white"}catch{return"purple-black"}}
function apply(v){const theme=normalize(v);document.body.dataset.theme=theme;document.documentElement.style.colorScheme=theme==="purple-black"?"dark":"light";try{if(localStorage.getItem(KEY)!==theme)localStorage.setItem(KEY,theme)}catch{}return theme}
apply(readLocal());
/* Older page snippets used dark/light/brand and could overwrite the shared theme.
   Reject those legacy values so the selected appearance cannot silently revert. */
if("MutationObserver" in window){
 const themeGuard=new MutationObserver(()=>{
  const current=document.body.dataset.theme;
  if(!VALID.has(current))apply(readLocal());
 });
 themeGuard.observe(document.body,{attributes:true,attributeFilter:["data-theme"]});
}
window.addEventListener("storage",e=>{if(e.key===KEY&&e.newValue)apply(e.newValue)});
window.addEventListener("gbd:theme-change",e=>apply(e.detail?.theme));
(async()=>{try{
 const [{getApp,getApps,initializeApp},{getAuth,onAuthStateChanged},{getFirestore,doc,onSnapshot}]=await Promise.all([
 import("https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js"),
 import("https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js"),
 import("https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js")]);
 const config={apiKey:"AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",authDomain:"global-business-director-7b2ee.firebaseapp.com",projectId:"global-business-director-7b2ee",storageBucket:"global-business-director-7b2ee.firebasestorage.app",messagingSenderId:"733831199717",appId:"1:733831199717:web:c63e396c42e1983373cd0c"};
 const app=getApps().length?getApp():initializeApp(config),auth=getAuth(app),db=getFirestore(app);
 let stopPreferenceSync=null;onAuthStateChanged(auth,user=>{if(stopPreferenceSync){stopPreferenceSync();stopPreferenceSync=null}if(!user)return;stopPreferenceSync=onSnapshot(doc(db,"users",user.uid),snap=>{if(!snap.exists())return;const data=snap.data()||{},prefs=data.preferences||{},saved=prefs.theme;
  if(saved==="purple-black"&&!prefs.themeChoiceVersion){
   apply("white");
   import("https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js").then(({updateDoc})=>updateDoc(doc(db,"users",user.uid),{preferences:{theme:"white",themeChoiceVersion:2}})).catch(error=>console.warn("Could not migrate the default GBD appearance:",error));
   return;
  }
  if(saved)apply(saved)},error=>console.warn("GBD appearance preference could not be synchronized:",error))});
 }catch(error){console.warn("GBD appearance loaded from this device; account sync unavailable:",error)}})();
})();
/* Consistent white appearance: high contrast text, surfaces, controls and icons. */
(()=>{if(document.getElementById("gbd-shared-white-theme"))return;const s=document.createElement("style");s.id="gbd-shared-white-theme";s.textContent=`
body[data-theme="white"]{background:#fff!important;color:#21143D!important;color-scheme:light!important}
body[data-theme="white"] :where(main,section,article,aside,footer,form,.panel,.card,.profile-card,.section,.side,.messaging,.inbox,.chat,.composer,.conversation-list,.conversation,.post,.post-card,.business-card,.member-card,.directory-card,.settings-card,.notice,.empty,.row,.item,.modal,.dialog,.dropdown,.menu,.content,.container,.wrap,.offering-card,.review-card,.listing,.followed-section){background-color:#fff!important;color:#21143D!important;border-color:#E5E7EB!important}
body[data-theme="white"] :where(header,.topbar,.gbd-mobile-nav,.inbox-head,.chat-head){background-color:#fff!important;color:#21143D!important;border-color:#E5E7EB!important}
body[data-theme="white"] :where(input,textarea,select){background:#fff!important;color:#21143D!important;border-color:#C9CDD5!important}
body[data-theme="white"] :where(a,button,label,.icon,svg){color:inherit}
body[data-theme="white"] :where(.muted,.hint,.desc,.sub,.meta,.post-date,small){color:#5F596B!important}
body[data-theme="white"] :where(button,.btn,[role="button"]){color:#21143D}
body[data-theme="white"] :where(.gbd-mobile-nav a[aria-current="page"],.active,.selected){color:#49365F!important}
`;document.head.appendChild(s)})();
