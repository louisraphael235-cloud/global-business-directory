/* GBD shared theme loader. Account preference is authoritative; local storage
   provides an immediate first paint and cross-tab synchronization. */
(()=>{"use strict";
const KEY="gbd-theme",VALID=new Set(["purple-black","white","purple-white"]);
function normalize(v){if(VALID.has(v))return v;if(v==="dark")return"purple-black";if(v==="light")return"white";if(v==="brand")return"purple-white";return"purple-black"}
function apply(v){const theme=normalize(v);document.body.dataset.theme=theme;document.documentElement.style.colorScheme=theme==="purple-black"?"dark":"light";try{localStorage.setItem(KEY,theme)}catch{}return theme}
try{apply(localStorage.getItem(KEY)||"purple-black")}catch{apply("purple-black")}
window.addEventListener("storage",e=>{if(e.key===KEY&&e.newValue)apply(e.newValue)});
window.addEventListener("gbd:theme-change",e=>apply(e.detail?.theme));
(async()=>{try{
 const [{getApp,getApps,initializeApp},{getAuth,onAuthStateChanged},{getFirestore,doc,onSnapshot}]=await Promise.all([
 import("https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js"),
 import("https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js"),
 import("https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js")]);
 const config={apiKey:"AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",authDomain:"global-business-director-7b2ee.firebaseapp.com",projectId:"global-business-director-7b2ee",storageBucket:"global-business-director-7b2ee.firebasestorage.app",messagingSenderId:"733831199717",appId:"1:733831199717:web:c63e396c42e1983373cd0c"};
 const app=getApps().length?getApp():initializeApp(config),auth=getAuth(app),db=getFirestore(app);
 let stopPreferenceSync=null;onAuthStateChanged(auth,user=>{if(stopPreferenceSync){stopPreferenceSync();stopPreferenceSync=null}if(!user)return;stopPreferenceSync=onSnapshot(doc(db,"users",user.uid),snap=>{if(!snap.exists())return;const saved=snap.data()?.preferences?.theme;if(saved)apply(saved)},error=>console.warn("GBD appearance preference could not be synchronized:",error))});
 }catch(error){console.warn("GBD shared appearance loaded locally; account sync unavailable:",error)}})();
})();