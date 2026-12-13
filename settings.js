// GBD Settings module. Extracted without changing the existing settings logic.

import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import{getAuth,onAuthStateChanged,signOut,updateProfile,sendPasswordResetEmail,setPersistence,browserLocalPersistence}from"https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import{getFirestore,doc,getDoc,setDoc,updateDoc,addDoc,collection,serverTimestamp}from"https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { setOnlineStatusPreference, watchOnlineStatusPreference } from "/presence.js";
const config={apiKey:"AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",authDomain:"global-business-director-7b2ee.firebaseapp.com",projectId:"global-business-director-7b2ee",storageBucket:"global-business-director-7b2ee.firebasestorage.app",messagingSenderId:"733831199717",appId:"1:733831199717:web:c63e396c42e1983373cd0c"};
const app=getApps().length ? getApp() : initializeApp(config),auth=getAuth(app),db=getFirestore(app),status=document.getElementById("status");let user=null;
try{await setPersistence(auth,browserLocalPersistence)}catch(error){console.warn("Local sign-in persistence unavailable; using Firebase default.",error)}
function note(t,type=""){status.textContent=t;status.className="notice"+(type?" "+type:"")}
const GBD_CALL_WORKER="https://gbd-call-notifications.louisraphael235.workers.dev";
const pushStatus=document.getElementById("pushNotificationStatus");
const pushButton=document.getElementById("enablePushNotifications");
function showPushStatus(message,type=""){if(pushStatus){pushStatus.textContent=message;pushStatus.className="notice"+(type?" "+type:"")}}
function vapidKeyToBytes(value){const normalized=value.replace(/-/g,"+").replace(/_/g,"/");const padded=normalized+"=".repeat((4-normalized.length%4)%4);return Uint8Array.from(atob(padded),ch=>ch.charCodeAt(0))}
async function registerPushForCurrentUser(requestPermission=false){
 if(!user)throw new Error("Please sign in again before enabling notifications.");
 if(!("Notification" in window)||!("serviceWorker" in navigator)||!("PushManager" in window))throw new Error("Push notifications are not supported by this browser.");
 let permission=Notification.permission;
 if(permission!=="granted"&&requestPermission)permission=await Notification.requestPermission();
 if(permission!=="granted")throw new Error(permission==="denied"?"Notifications are blocked. Allow them for this website in your browser settings.":"Tap Enable notifications and choose Allow when your browser asks.");
 const registration=await navigator.serviceWorker.register("/service-worker.js");
 await navigator.serviceWorker.ready;
 const keyResponse=await fetch(GBD_CALL_WORKER+"/public-key");
 const keyData=await keyResponse.json();
 if(!keyResponse.ok||!keyData.publicKey)throw new Error(keyData.error||"Could not load the notification service.");
 let subscription=await registration.pushManager.getSubscription();
 if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidKeyToBytes(keyData.publicKey)});
 const idToken=await user.getIdToken(true);
 const response=await fetch(GBD_CALL_WORKER+"/subscribe",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({idToken,subscription:subscription.toJSON()})});
 const result=await response.json();
 if(!response.ok||!result.success)throw new Error(result.error||"This device could not be registered.");
 showPushStatus("Notifications are enabled and this device is registered for message and call alerts.","success");
 return true;
}
pushButton.addEventListener("click",async()=>{
 pushButton.disabled=true;showPushStatus("Setting up notifications on this device…");
 try{await registerPushForCurrentUser(true);pushButton.textContent="Notifications enabled"}
 catch(error){console.warn("Settings push registration failed:",error);showPushStatus(error.message||"Could not enable notifications.","error")}
 finally{pushButton.disabled=false}
});
const themeKey="gbd-theme",themeChoice=document.getElementById("themeChoice");function resolveTheme(t){return t==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):t}function applyTheme(t){const r=resolveTheme(t);if(t==="brand")document.body.removeAttribute("data-theme");else document.body.dataset.theme=r;document.documentElement.style.colorScheme=r==="dark"?"dark":"light";themeChoice.value=t}applyTheme(localStorage.getItem(themeKey)||"brand");document.getElementById("saveAppearance").addEventListener("click",async()=>{const theme=themeChoice.value;localStorage.setItem(themeKey,theme);applyTheme(theme);try{if(user)await updateDoc(doc(db,"users",user.uid),{"preferences.theme":theme,updatedAt:serverTimestamp()});note("Appearance saved across the website.","success")}catch(e){note("Saved on this device; account sync failed: "+e.message,"error")}});
onAuthStateChanged(auth,async u=>{if(!u){location.replace("account.html");return}document.body.dataset.authenticated="true";user=u;try{const ref=doc(db,"users",u.uid),snap=await getDoc(ref),d=snap.exists()?snap.data():{};document.getElementById("displayName").value=d.displayName||u.displayName||"";document.getElementById("email").value=u.email||"";const prefs=d.preferences||{};if(prefs.theme){localStorage.setItem(themeKey,prefs.theme);applyTheme(prefs.theme)}document.getElementById("profileVisible").checked=prefs.profileVisible!==false;document.getElementById("showOnlineStatus").checked=true;watchOnlineStatusPreference(u.uid,value=>{document.getElementById("showOnlineStatus").checked=value});
const soundDefaults={voice:"classic",video:"soft",message:"digital",volume:70};const soundPrefs={...soundDefaults,...(prefs.sounds||{})};["voice","video","message"].forEach(k=>document.getElementById(k+"Sound").value=soundPrefs[k]);document.getElementById("soundVolume").value=soundPrefs.volume;document.getElementById("soundVolumeValue").textContent=soundPrefs.volume+"%";document.getElementById("settingsLayout").classList.remove("hidden");if("Notification" in window&&Notification.permission==="granted"){registerPushForCurrentUser(false).catch(error=>{console.warn("Could not refresh this device notification registration:",error);showPushStatus(error.message||"Notifications need setup. Tap Enable notifications to retry.","error")})}else if(!("Notification" in window)){showPushStatus("This browser does not support push notifications.","error")}else if(Notification.permission==="denied"){showPushStatus("Notifications are blocked for this website. Allow them in your browser settings.","error")}else{showPushStatus("Notifications are not enabled yet. Tap Enable notifications and choose Allow.")}note("Your settings are ready.")}catch(e){note("Could not load settings: "+e.message,"error")}});
document.getElementById("saveProfile").addEventListener("click",async()=>{const name=document.getElementById("displayName").value.trim();if(!name){note("Please enter a display name.","error");return}try{await updateProfile(user,{displayName:name});await setDoc(doc(db,"users",user.uid),{displayName:name,updatedAt:serverTimestamp()},{merge:true});await setDoc(doc(db,"publicProfiles",user.uid),{displayName:name,updatedAt:serverTimestamp()},{merge:true});note("Your profile name has been updated.","success")}catch(e){note("Could not update your name: "+e.message,"error")}});
document.getElementById("savePrivacy").addEventListener("click",async()=>{try{await updateDoc(doc(db,"users",user.uid),{"preferences.profileVisible":document.getElementById("profileVisible").checked,updatedAt:serverTimestamp()});await setOnlineStatusPreference(user.uid,document.getElementById("showOnlineStatus").checked);note("Privacy settings saved. Your online-status choice is now applied.","success")}catch(e){note("Could not save privacy settings: "+e.message,"error")}});


const soundDefaults={voice:"classic",video:"soft",message:"digital",volume:70};
let previewContext=null,previewTimers=[];
function stopPreview(){previewTimers.forEach(clearTimeout);previewTimers=[];try{previewContext?.close()}catch{}previewContext=null}
function playTone(kind,choice,volume,repeat=false){
 stopPreview();if(choice==="silent"||Number(volume)<=0)return;
 const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
 previewContext=new AC();const ctx=previewContext,patterns={classic:[[660,0],[880,260],[660,560],[880,820]],soft:[[523,0],[659,260],[784,520]],digital:[[880,0],[1175,150],[988,300],[1320,470]],chime:[[784,0],[1046,300],[1318,600]],urgent:[[880,0],[880,180],[660,420],[880,600],[880,780]],marimba:[[523,0],[659,180],[784,360],[1046,540]],bell:[[1046,0],[1318,360],[1568,720]],pulse:[[440,0],[660,160],[440,320],[660,480],[440,640]],radar:[[440,0],[554,180],[659,360],[784,540],[988,720]],festive:[[659,0],[784,180],[988,360],[784,540],[1046,720]],piano:[[523,0],[659,240],[784,480],[659,720]],alert:[[988,0],[988,140],[1318,330],[988,470],[1568,660]]};const seq=patterns[choice]||patterns.classic;
 const play=()=>{seq.forEach(([freq,delay])=>{const t=ctx.currentTime+delay/1000,osc=ctx.createOscillator(),gain=ctx.createGain();osc.type="sine";osc.frequency.value=freq;gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(Math.min(.75,Number(volume)/100*.75),t+.025);gain.gain.exponentialRampToValueAtTime(.001,t+.24);osc.connect(gain);gain.connect(ctx.destination);osc.start(t);osc.stop(t+.2)})};
 play();if(repeat){const timer=setInterval(()=>{if(previewContext===ctx)play()},1800);previewTimers.push(timer)}else{const timer=setTimeout(()=>{if(previewContext===ctx)stopPreview()},1200);previewTimers.push(timer)}
}
document.getElementById("soundVolume").addEventListener("input",e=>document.getElementById("soundVolumeValue").textContent=e.target.value+"%");
document.querySelectorAll(".sound-preview").forEach(b=>b.addEventListener("click",()=>{const k=b.dataset.sound;playTone(k,document.getElementById(k+"Sound").value,document.getElementById("soundVolume").value,false)}));
document.getElementById("saveSounds").addEventListener("click",async()=>{if(!user){note("Sign in to save sound preferences.","error");return}const sounds={voice:document.getElementById("voiceSound").value,video:document.getElementById("videoSound").value,message:document.getElementById("messageSound").value,volume:Number(document.getElementById("soundVolume").value)};try{await setDoc(doc(db,"users",user.uid),{preferences:{sounds},updatedAt:serverTimestamp()},{merge:true});localStorage.setItem("gbd-sounds",JSON.stringify(sounds));note("Call and message sounds saved to your account.","success")}catch(e){note("Could not save sounds: "+e.message,"error")}});

document.getElementById("resetPassword").addEventListener("click",async()=>{try{if(!user.email)throw new Error("No email address is associated with this account.");await sendPasswordResetEmail(auth,user.email);note("Password reset email sent. Check your inbox and spam folder.","success")}catch(e){note("Could not send reset email: "+e.message,"error")}});
async function leaveAccount(){if(window.gbdSecureSignOut){await window.gbdSecureSignOut();return}await signOut(auth);location.replace("/account.html?loggedOut=1")}document.getElementById("switchAccount").addEventListener("click",async()=>{try{await leaveAccount()}catch(e){note("Could not switch account: "+e.message,"error")}});document.getElementById("signOut").addEventListener("click",async e=>{e.preventDefault();try{await leaveAccount()}catch(err){note("Could not sign out: "+err.message,"error")}});
document.getElementById("signOutSettings").addEventListener("click",async()=>{try{await leaveAccount()}catch(err){note("Could not sign out: "+err.message,"error")}});
document.querySelector('.gbd-mobile-nav [data-action="signout"]')?.addEventListener("click",async e=>{e.preventDefault();try{await leaveAccount()}catch(err){note("Could not sign out: "+err.message,"error")}});
document.getElementById("deleteAccountBtn").addEventListener("click",async()=>{if(!user)return;const button=document.getElementById("deleteAccountBtn");if(button.dataset.submitted==="true")return;const ok=confirm("Submit an account deletion request? Your account will NOT be deleted immediately. Support will verify your identity before processing it. Your shared content is intended to remain. Continue?");if(!ok)return;button.disabled=true;try{await addDoc(collection(db,"supportReports"),{category:"Account or sign-in problem",subject:"Account deletion request",message:"The signed-in member requests closure of their Global Business Directory account. They understand that access will be removed only after support verification and that shared posts, pictures, chats, reviews and business content should be preserved where appropriate.",contactEmail:user.email||"",reporterUid:user.uid,relatedBusiness:"",createdAt:serverTimestamp(),status:"New"});button.dataset.submitted="true";button.textContent="Request submitted";button.setAttribute("aria-disabled","true");note("Your account deletion request has been submitted to support. Your account is still active until your identity is verified and the request is processed.","success")}catch(error){console.error("Account deletion request failed:",error);button.disabled=false;note("We could not submit your request. Please try again later or contact support.","error")}});
