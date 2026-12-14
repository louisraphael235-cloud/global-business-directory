// GBD communication module: messaging, notifications, voice notes, voice calls and video calls.
// Existing Firebase/WebRTC logic preserved during extraction.
import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getGbdApp } from "./firebase-config.js";
import{getAuth,onAuthStateChanged,setPersistence,browserLocalPersistence}from"https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import{getFirestore,doc,getDoc,setDoc,updateDoc,collection,query,where,onSnapshot,addDoc,orderBy,serverTimestamp,getDocs,arrayUnion,arrayRemove,increment,writeBatch,runTransaction}from"https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { followUser, unfollowUser, isFollowingUser } from "./follow-service.js";import{watchPresence,applyOnlineDot,startPresence}from"/presence.js";

const app=getGbdApp(),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
try{await setPersistence(auth,browserLocalPersistence)}catch(error){console.warn("Local sign-in persistence unavailable; using Firebase default.",error)}
const GBD_CALL_WORKER = "https://gbd-call-notifications.louisraphael235.workers.dev";
let callPushReady = false;

function vapidKeyToBytes(value) {
 const normalized=value.replace(/-/g,"+").replace(/_/g,"/");
 const padded=normalized+"=".repeat((4-normalized.length%4)%4);
 return Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
}

async function enableCallPushNotifications() {
 if(!me)throw new Error("Please sign in again before enabling call alerts.");
 if(!("serviceWorker" in navigator)||!("PushManager" in window))throw new Error("Push notifications are not supported by this browser.");
 if(!("Notification" in window))throw new Error("Browser notifications are not supported.");

 let permission=Notification.permission;
 if(permission!=="granted")permission=await Notification.requestPermission();
 if(permission!=="granted")throw new Error("Please allow notifications in your browser settings.");

 const registration=await navigator.serviceWorker.register("/service-worker.js");
 await navigator.serviceWorker.ready;

 const keyResponse=await fetch(GBD_CALL_WORKER+"/public-key");
 const keyData=await keyResponse.json();
 if(!keyResponse.ok||!keyData.publicKey)throw new Error(keyData.error||"Could not load notification public key.");

 let subscription=await registration.pushManager.getSubscription();
 if(!subscription) {
  subscription=await registration.pushManager.subscribe({
   userVisibleOnly:true,
   applicationServerKey:vapidKeyToBytes(keyData.publicKey)
  });
 }

 const idToken=await me.getIdToken(true);
 const response=await fetch(GBD_CALL_WORKER+"/subscribe",{
  method:"POST",
  headers:{"Content-Type":"application/json"},
  body:JSON.stringify({idToken,subscription:subscription.toJSON()})
 });
 const result=await response.json();
 if(!response.ok||!result.success)throw new Error(result.error||"Could not register this phone for call notifications.");

 callPushReady=true;
 updateNotificationPermissionUI();
 return true;
}

async function sendIncomingCallPush(targetUid,callType,callId) {
 if(!me)return;
 const idToken=await me.getIdToken();
 let callerName=me.displayName||me.email||"A GBD member";
 let callerPhoto="";
 try {
  const profile=await getDoc(doc(db,"publicProfiles",me.uid));
  if(profile.exists()) {
   const data=profile.data()||{};
   callerName=data.displayName||data.fullName||data.name||data.username||callerName;
   callerPhoto=data.profilePhoto||data.photoURL||data.avatarUrl||data.photoUrl||"";
  }
 } catch(e) { console.warn("Caller profile for push unavailable",e); }

 const response=await fetch(GBD_CALL_WORKER+"/notify",{
  method:"POST",
  headers:{"Content-Type":"application/json"},
  body:JSON.stringify({
   idToken,targetUid,callType:callType==="voice"?"audio":callType,callId,
   callerName:String(callerName).slice(0,80),
   callerPhoto:typeof callerPhoto==="string"&&callerPhoto.startsWith("https://")?callerPhoto:""
  })
 });
 const result=await response.json();
 if(!response.ok||!result.success)throw new Error(result.error||"Call notification could not be sent.");
 return result;
}

let me=null,activeId=null,activeData=null,stopInbox=null,stopPrefs=null,stopMessages=null,stopTypingWatch=null,typingTimer=null,conversations=[],followedPeople=[];let conversationPrefs={};
let messageSelectionMode=false,selectedMessageIds=new Set(),ownMessageIds=[],pendingSavedMessageId=null,showArchivedConversations=false,activePeerBlocked=false,activeInboxFilter="all";let inboxSortMode="recent";
function syncMessageSelectionControls(){
 document.querySelectorAll("#chatMessages .message-select-control").forEach(x=>x.remove());
 if(!messageSelectionMode)return;
 document.querySelectorAll("#chatMessages .bubble").forEach(b=>{if(b.dataset.messageDeleted==="true")return;const label=document.createElement("label");label.className="message-select-control";const box=document.createElement("input");box.type="checkbox";box.className="message-select-checkbox";box.checked=selectedMessageIds.has(b.dataset.messageId);box.setAttribute("aria-label","Select this message");box.addEventListener("change",()=>{if(box.checked)selectedMessageIds.add(b.dataset.messageId);else selectedMessageIds.delete(b.dataset.messageId);updateBulkMessageBar()});label.append(box,document.createTextNode("Select"));const time=b.querySelector("small");if(time)time.prepend(label)});
}
function updateBulkMessageBar(){
 const bar=$("bulkMessageBar");if(!bar)return;
 bar.classList.toggle("active",messageSelectionMode);bar.replaceChildren();
 if(!messageSelectionMode)return;
 const label=document.createElement("strong");label.textContent=selectedMessageIds.size+" selected";bar.appendChild(label);
 const all=document.createElement("button");all.type="button";all.textContent="Select all";all.disabled=!ownMessageIds.length;all.addEventListener("click",()=>{selectedMessageIds=new Set([...document.querySelectorAll("#chatMessages .bubble")].filter(b=>b.dataset.messageDeleted!=="true").map(b=>b.dataset.messageId));document.querySelectorAll("#chatMessages .message-select-checkbox").forEach(c=>c.checked=true);updateBulkMessageBar()});bar.appendChild(all);
 const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Cancel";cancel.addEventListener("click",()=>{messageSelectionMode=false;selectedMessageIds.clear();document.querySelectorAll("#chatMessages .message-select-control").forEach(x=>x.remove());updateBulkMessageBar();const b=$("toggleMessageSelection");if(b)b.textContent="Select"});bar.appendChild(cancel);
 const del=document.createElement("button");del.type="button";del.className="danger";del.textContent="Delete selected";del.disabled=!selectedMessageIds.size;del.addEventListener("click",bulkDeleteSelectedMessages);bar.appendChild(del);
}
async function bulkDeleteSelectedMessages(){
 const ids=[...selectedMessageIds].filter(id=>ownMessageIds.includes(id));if(!ids.length)return;
 if(!confirm("Delete "+ids.length+" selected message"+(ids.length===1?"":"s")+" for everyone? This cannot be undone."))return;
 const bar=$("bulkMessageBar"),buttons=bar?.querySelectorAll("button")||[];buttons.forEach(b=>b.disabled=true);
 try{for(let i=0;i<ids.length;i+=400){const batch=writeBatch(db);ids.slice(i,i+400).forEach(id=>batch.update(doc(db,"conversations",activeId,"messages",id),{text:"",mediaUrl:"",mediaType:null,deletedForEveryone:true,deletedBy:me.uid,deletedAt:serverTimestamp()}));await batch.commit()}selectedMessageIds.clear();messageSelectionMode=false;updateBulkMessageBar();const toggle=$("toggleMessageSelection");if(toggle)toggle.textContent="Select";notice(ids.length+" message"+(ids.length===1?"":"s")+" deleted.","success")}catch(e){notice("Some messages could not be deleted: "+e.message+". Your remaining selection is preserved.","error");updateBulkMessageBar()}
}
function updateArchivedToggle(){const b=$("toggleArchivedConversations");if(!b)return;b.textContent=showArchivedConversations?"▣ Show inbox":"▣ Show archived";b.setAttribute("aria-pressed",String(showArchivedConversations));b.setAttribute("aria-label",showArchivedConversations?"Viewing archived conversations. Activate to return to inbox.":"Viewing inbox. Activate to show archived conversations.")}updateArchivedToggle();$("toggleArchivedConversations").addEventListener("click",()=>{showArchivedConversations=!showArchivedConversations;updateArchivedToggle();renderInbox()});
async function showSavedMessages(){
 const overlay=$("savedMessagesOverlay"),list=$("savedMessagesList"),status=$("savedMessagesStatus");overlay.classList.add("open");list.replaceChildren();status.textContent="Loading your saved messages…";
 try{const results=[];for(const c of conversations){const q=query(collection(db,"conversations",c.id,"messages"),where("savedBy","array-contains",me.uid));const snap=await getDocs(q);snap.forEach(d=>results.push({id:d.id,conversation:c,message:d.data()}))}
 results.sort((a,b)=>(b.message.createdAt?.toMillis?.()||0)-(a.message.createdAt?.toMillis?.()||0));status.textContent=results.length?results.length+" saved message"+(results.length===1?"":"s"):"You have not saved any messages yet.";
 results.forEach(item=>{const row=document.createElement("div");row.className="saved-message-item";const content=document.createElement("div");content.className="saved-message-content";const who=document.createElement("strong");who.textContent=item.conversation.conversationType==="member"?nameFor(item.conversation):(item.conversation.businessName||nameFor(item.conversation));const preview=document.createElement("div");const m=item.message;preview.textContent=m.deletedForEveryone?"This message was deleted":m.text||(m.mediaType==="image"?"📷 Photo":m.mediaType==="audio"?"🎙 Voice message":"Saved message");const when=document.createElement("small");when.textContent=dateText(m.createdAt);content.append(who,preview,when);const open=document.createElement("button");open.type="button";open.textContent="Open";open.addEventListener("click",async()=>{pendingSavedMessageId=item.id;overlay.classList.remove("open");await openConversation(item.conversation.id,item.conversation)});row.append(content,open);list.appendChild(row)});
 }catch(e){status.textContent="Could not load saved messages: "+e.message;notice("Saved messages could not be loaded.","error")}
}
async function exportActiveConversation(){if(!activeId||!activeData||!me)return;const button=$("exportChatButton");if(button){button.disabled=true;button.textContent="…"}try{const snap=await getDocs(query(collection(db,"conversations",activeId,"messages"),orderBy("createdAt","asc")));const title=activeData.conversationType==="member"?nameFor(activeData):(activeData.businessName||nameFor(activeData));const lines=["Global Business Directory — Conversation Export","Conversation: "+title,"Exported: "+new Date().toLocaleString(),""];snap.docs.forEach(d=>{const m=d.data();const time=m.createdAt?.toDate?.()?.toLocaleString?.()||"";let body=m.deletedForEveryone?"[Message deleted]":(m.text||"");if(m.mediaType==="image")body+=(body?" ":"")+"[Photo attachment"+(m.mediaUrl?": "+m.mediaUrl:"")+"]";if(m.mediaType==="audio")body+=(body?" ":"")+"[Voice message"+(m.mediaUrl?": "+m.mediaUrl:"")+"]";if(!body)body="[Message]";lines.push("["+time+"] "+(m.senderName|| (m.senderId===me.uid?"You":"Member"))+": "+body)});const blob=new Blob([lines.join("\n")],{type:"text/plain;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="conversation-"+new Date().toISOString().slice(0,10)+".txt";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);notice("Conversation export is ready.","success")}catch(e){notice("Could not export this conversation: "+e.message,"error")}finally{if(button){button.disabled=false;button.textContent="⇩"}}}
function peerUserId(data){if(!data||!me)return null;return data.conversationType==="member"?(data.customerId===me.uid?data.ownerId:data.customerId):(data.customerId===me.uid?data.ownerId:data.customerId)}
async function refreshBlockState(){const peer=peerUserId(activeData);if(!peer){activePeerBlocked=false;return}try{const snap=await getDoc(doc(db,"users",me.uid));activePeerBlocked=(snap.data()?.blockedUsers||[]).includes(peer)}catch(e){console.warn("Could not check block state",e);activePeerBlocked=false}applyBlockState()}
function applyBlockState(){const composer=$("messageText"),send=$("sendButton"),voice=$("voiceRecordButton"),call=$("voiceCallButton"),video=$("videoCallButton");[composer,send,voice,call,video].forEach(el=>{if(el)el.disabled=activePeerBlocked});const safety=$("chatSafetyToggle");if(safety)safety.textContent=activePeerBlocked?"Unblock":"Safety";let banner=$("blockedContactNotice");if(activePeerBlocked){if(!banner){banner=document.createElement("div");banner.id="blockedContactNotice";banner.style.cssText="padding:10px 14px;background:#fff1f0;color:#a12b24;text-align:center;font-size:13px;border-top:1px solid #ffd5d1";$("composer").insertAdjacentElement("beforebegin",banner)}banner.textContent="You blocked this contact. Sending messages and calls is disabled until you unblock them."}else if(banner)banner.remove()}
async function toggleContactBlock(){const peer=peerUserId(activeData);if(!peer||peer===me.uid){notice("This contact cannot be blocked from this conversation.","error");return}const shouldBlock=!activePeerBlocked;if(shouldBlock&&!confirm("Block this contact? You will not be able to send messages or calls from this chat until you unblock them."))return;try{await updateDoc(doc(db,"users",me.uid),{blockedUsers:shouldBlock?arrayUnion(peer):arrayRemove(peer)});activePeerBlocked=shouldBlock;applyBlockState();notice(shouldBlock?"Contact blocked on your account.":"Contact unblocked.","success")}catch(e){notice("Could not update block settings. "+e.message,"error")}}
async function reportContact(){const peer=peerUserId(activeData);if(!peer){notice("This contact cannot be reported from this conversation.","error");return}const reason=prompt("Why are you reporting this contact?\nEnter a short reason (for example: spam, harassment, impersonation, or scam).");if(!reason||!reason.trim())return;try{await addDoc(collection(db,"reports"),{type:"messaging_contact",reportedUserId:peer,reporterId:me.uid,conversationId:activeId,reason:reason.trim().slice(0,1000),status:"new",createdAt:serverTimestamp()});notice("Report submitted. Thank you for helping keep the community safe.","success")}catch(e){notice("Could not submit the report. "+e.message,"error")}}
function addOwnerCheck(el,uid){if(!uid)return;const add=()=>{if(el.querySelector&&el.querySelector(".verified-check"))return;const b=document.createElement("span");b.className="verified-check";b.textContent="✓";b.setAttribute("role","img");b.setAttribute("aria-label","Verified account");b.style.cssText="display:inline-grid;place-items:center;width:16px;height:16px;margin-left:5px;vertical-align:middle;border-radius:50%;background:#1877F2;color:#fff;font:700 11px/1 Arial,sans-serif";el.appendChild(b)};if(uid==="XWHEYBX7B0TMLIAC2UPhghngLZH3"){add();return}getDoc(doc(db,"publicProfiles",uid)).then(s=>{if(s.exists()){const p=s.data();if(p.verified===true||p.isVerified===true||p.verificationStatus==="approved")add()}}).catch(()=>{})}

/* Secure WebRTC calling. STUN is included; a TURN relay is recommended for reliable
   connections across restrictive mobile networks and NATs. */
let activeCallId=null, activeCallType=null, activeCallRole=null, activeCallParticipants=[], peerConnection=null;
let localCallStream=null, remoteCallStream=null, stopCallDoc=null, stopCallSignals=null, currentCameraFacing="environment";
let queuedIceCandidates=[], processedSignals=new Set(), callBusy=false, incomingCallData=null;
const callOverlay=$("gbdCallOverlay"), callTitle=$("gbdCallTitle"), callState=$("gbdCallState");
const remoteVideo=$("gbdRemoteVideo"), localVideo=$("gbdLocalVideo");

const audioPlaceholder=$("gbdCallAudioPlaceholder");
async function setCallAvatar(uid,fallbackName){
 if(!audioPlaceholder)return;
 audioPlaceholder.classList.add("has-caller-avatar");
 const avatar=document.createElement("div");
 avatar.className="gbd-caller-avatar";
 avatar.textContent="👤";
 audioPlaceholder.replaceChildren(avatar);
 if(!uid)return;
 try{
  const snap=await getDoc(doc(db,"publicProfiles",uid));
  if(!snap.exists())return;
  const profile=snap.data()||{};
  const name=String(profile.displayName||profile.fullName||profile.name||profile.username||fallbackName||"Caller").trim();
  const photo=profile.profilePhoto||profile.photoURL||profile.avatarUrl||profile.photoUrl;
  if(name){
   const callKind=activeCallType==="video"?"Video":"Voice";
   callTitle.textContent=name;
  }
  if(typeof photo==="string"&&/^https:\/\//i.test(photo)){
   const img=document.createElement("img");img.src=photo;img.alt=name+" profile picture";img.referrerPolicy="no-referrer";
   img.onerror=()=>{img.remove();avatar.textContent="👤"};
   avatar.replaceChildren(img);
  }else avatar.textContent=(name.charAt(0)||"👤").toUpperCase();
 }catch(e){console.warn("Caller profile unavailable",e)}
}
async function notifyIncomingCall(data,id){
 if(!document.hidden||!("Notification" in window)||Notification.permission!=="granted")return;
 const kind=data.callType==="video"?"video":"voice";
 try{
  if("serviceWorker" in navigator){
   const registration=await navigator.serviceWorker.ready;
   await registration.showNotification("Incoming "+kind+" call",{body:"Someone is calling you on Global Business Directory.",tag:"gbd-call-"+id,renotify:true,requireInteraction:true,data:{url:"/messages.html",callId:id}});
  }else new Notification("Incoming "+kind+" call",{body:"Someone is calling you on Global Business Directory."});
 }catch(e){console.warn("Incoming call notification unavailable",e)}
}

function callUi(show){callOverlay.dataset.callType=activeCallType||"";if(!show)callOverlay.classList.remove("video-call-connected","video-call-preview-ready","swap-video-views","minimized");callOverlay.classList.toggle("open",!!show);document.documentElement.classList.toggle("gbd-call-open",!!show&&!callOverlay.classList.contains("minimized"));document.body.classList.toggle("gbd-call-open",!!show&&!callOverlay.classList.contains("minimized"))}
function callButtons(mode){
 $("gbdAcceptCall").hidden=mode!=="incoming";
 $("gbdRejectCall").hidden=mode!=="incoming";
 $("gbdMuteCall").hidden=mode!=="active";
 $("gbdSpeakerCall").hidden=mode!=="active";
 $("gbdUpgradeVideoCall").hidden=mode!=="active"||activeCallType==="video";
 $("gbdCameraCall").hidden=mode!=="active"||activeCallType!=="video";
 $("gbdSwitchCameraCall").hidden=mode!=="active"||activeCallType!=="video";
  $("gbdSwapVideoViews").hidden=mode!=="active"||activeCallType!=="video"||!callOverlay.classList.contains("video-call-connected");
 $("gbdEndCall").hidden=mode!=="active";
 updateCallToggle($("gbdMuteCall"),true,"Mute microphone","Unmute microphone");
 updateCallToggle($("gbdCameraCall"),true,"Turn camera off","Turn camera on");
}
let callTimerInterval=null,callConnectedAt=0,speakerOutputActive=false;
function stopCallTimer(){if(callTimerInterval){clearInterval(callTimerInterval);callTimerInterval=null}callConnectedAt=0}
function startCallTimer(){
 if(callTimerInterval)return;
 callConnectedAt=Date.now();
 const tick=()=>{const seconds=Math.max(0,Math.floor((Date.now()-callConnectedAt)/1000));callState.textContent=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0")};
 tick();callTimerInterval=setInterval(tick,1000);
}
function setCallState(t){callState.textContent=t}
function stopCallResources(){
 if(stopCallDoc){stopCallDoc();stopCallDoc=null}
 if(stopCallSignals){stopCallSignals();stopCallSignals=null}
 if(peerConnection){peerConnection.ontrack=null;peerConnection.onicecandidate=null;peerConnection.close();peerConnection=null}
 if(localCallStream){localCallStream.getTracks().forEach(t=>t.stop());localCallStream=null}
 if(remoteCallStream){remoteCallStream.getTracks().forEach(t=>t.stop());remoteCallStream=null}
 remoteVideo.srcObject=null;remoteVideo.muted=false;localVideo.srcObject=null;
 queuedIceCandidates=[];processedSignals.clear();callBusy=false;
}
function clearCallUi(){stopCallTimer();stopDirectoryRingtone();updateSpeakerToggle(false);callOverlay.classList.remove("video-call-connected","video-call-preview-ready","minimized");stopCallResources();audioPlaceholder.classList.remove("has-caller-avatar");audioPlaceholder.replaceChildren();activeCallId=null;activeCallType=null;activeCallRole=null;incomingCallData=null;callUi(false)}
async function addIceSignal(candidate){
 if(!activeCallId||!me)return;
 const recipient=(activeCallParticipants||[]).find(uid=>uid!==me.uid);
 if(!recipient)return;
 await addDoc(collection(db,"calls",activeCallId,"signaling"),{
  senderId:me.uid,recipientId:recipient,kind:"ice",
  payload:candidate.toJSON(),createdAt:serverTimestamp()
 });
}
async function setupPeerConnection(callData){
 const turnResponse=await fetch("https://gbdvoicevideo.metered.live/api/v1/turn/credentials?apiKey=5a92af8dacb49d31916ba09d7195f87556d5");
 if(!turnResponse.ok)throw new Error("Could not load the Metered TURN configuration (HTTP "+turnResponse.status+").");
 const iceServers=await turnResponse.json();
 if(!Array.isArray(iceServers)||!iceServers.length)throw new Error("Metered returned an empty TURN configuration.");
 peerConnection=new RTCPeerConnection({iceServers});
 remoteCallStream=new MediaStream();
 remoteVideo.srcObject=remoteCallStream;
 remoteVideo.muted=false;remoteVideo.volume=1;
 peerConnection.ontrack=e=>{
  e.streams[0]?.getTracks().forEach(track=>remoteCallStream.addTrack(track));
  if(!e.streams.length)remoteCallStream.addTrack(e.track);
  remoteVideo.muted=false;remoteVideo.volume=1;remoteVideo.play().catch(error=>console.warn("Remote call audio playback needs a user gesture",error));callOverlay.classList.add("video-call-connected");stopDirectoryRingtone();setCallState("Connected");
 };
 peerConnection.onicecandidate=e=>{if(e.candidate)addIceSignal(e.candidate).catch(err=>console.warn("ICE signal failed",err))};
 peerConnection.onconnectionstatechange=()=>{
  const state=peerConnection?.connectionState;
  if(state==="connected"){stopDirectoryRingtone();callOverlay.classList.add("video-call-connected");setCallState("Connected")}  else if(state==="connecting")setCallState("Connecting…");
  else if(state==="failed")setCallState("Connection failed. A TURN relay may be required.");
  else if(state==="disconnected")setCallState("Connection interrupted…");
 };
 if(localCallStream)localCallStream.getTracks().forEach(track=>peerConnection.addTrack(track,localCallStream));
 for(const candidate of queuedIceCandidates.splice(0)){
  try{await peerConnection.addIceCandidate(new RTCIceCandidate(candidate))}catch(e){console.warn("Queued ICE candidate rejected",e)}
 }
}
async function getCallVideoStream(facing="user",includeAudio=false){
 const facingMode={ideal:facing};
 const attempts=[
  {facingMode,width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}},
  {facingMode,width:{ideal:960},height:{ideal:540},frameRate:{ideal:24,max:30}},
  {facingMode}
 ];
 let lastError=null;
 for(const video of attempts){
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:includeAudio,video});
   const track=stream.getVideoTracks()[0];
   if(track){
    try{await track.applyConstraints({width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}})}catch(constraintError){console.info("Camera is using its supported default quality",constraintError)}
   }
   return stream;
  }catch(error){lastError=error}
 }
 throw lastError||new Error("The camera could not be started.");
}
async function acquireCallMedia(type){
 if(!navigator.mediaDevices?.getUserMedia)throw new Error("Microphone and camera access require a supported secure browser.");
 currentCameraFacing="user";
 let mediaConstraints={audio:true,video:false};
 if(type==="video"){
  try{localCallStream=await getCallVideoStream("user",true)}
  catch(cameraError){throw new Error("The front camera could not be opened. Check camera permission and try again. "+(cameraError.message||""))}
 }else{
  localCallStream=await navigator.mediaDevices.getUserMedia(mediaConstraints);
 }
 localVideo.muted=true;
 localVideo.playsInline=true;
 localVideo.srcObject=localCallStream;
 localVideo.style.display=type==="video"?"block":"none";
 audioPlaceholder.hidden=false;
 if(type==="video"){
  callOverlay.classList.add("video-call-preview-ready");
  const switchButton=$("gbdSwitchCameraCall");
  switchButton.title="Switch to rear camera";
  switchButton.setAttribute("aria-label","Switch to rear camera");
  localVideo.play().catch(()=>{});
 }
}
async function switchLiveCallToVideo(){
 if(!activeCallId||activeCallType==="video"||!peerConnection||!localCallStream||callBusy)return;
 const button=$("gbdUpgradeVideoCall");button.disabled=true;callBusy=true;
 try{
  setCallState("Opening camera…");
  const cameraStream=await getCallVideoStream("user",false);
  const cameraTrack=cameraStream.getVideoTracks()[0];
  if(!cameraTrack)throw new Error("The camera did not provide a video track.");
  localCallStream.addTrack(cameraTrack);
  peerConnection.addTrack(cameraTrack,localCallStream);
  localVideo.srcObject=localCallStream;localVideo.style.display="block";localVideo.muted=true;localVideo.playsInline=true;
  await localVideo.play().catch(()=>{});
  currentCameraFacing="user";
  const offer=await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  const recipient=activeCallParticipants.find(uid=>uid!==me.uid);
  await addDoc(collection(db,"calls",activeCallId,"signaling"),{senderId:me.uid,recipientId:recipient,kind:"upgrade-offer",payload:peerConnection.localDescription.toJSON(),createdAt:serverTimestamp()});
  activeCallType="video";callOverlay.dataset.callType="video";callOverlay.classList.add("video-call-preview-ready");
  await updateDoc(doc(db,"calls",activeCallId),{callType:"video",updatedAt:serverTimestamp()});
  callButtons("active");setCallState("Waiting for video…");
 }catch(error){
  notice("Could not switch to video: "+(error.message||"Camera unavailable"),"error");
  setCallState("Voice call");
 }finally{button.disabled=false;callBusy=false}
}
async function switchLiveCallCamera(){
 if(activeCallType!=="video"||!localCallStream||!peerConnection)return;
 const button=$("gbdSwitchCameraCall");
 const sender=peerConnection.getSenders().find(item=>item.track?.kind==="video");
 if(!sender){notice("The video connection is not ready yet.","error");return}
 const previousFacing=currentCameraFacing||"user";
 const next=previousFacing==="user"?"environment":"user";
 const oldTrack=localCallStream.getVideoTracks()[0];
 button.disabled=true;
 try{
  // Android devices often cannot open both physical cameras simultaneously.
  // Stop the active camera before requesting the other one.
  if(oldTrack){await sender.replaceTrack(null);localCallStream.removeTrack(oldTrack);oldTrack.stop()}
  // Try the requested camera once. If it fails, the catch block below
  // restores the previous camera rather than repeating the same request.
  const nextStream=await getCallVideoStream(next,false);
  const nextTrack=nextStream.getVideoTracks()[0];
  if(!nextTrack)throw new Error("The selected camera did not return a video track.");
  await sender.replaceTrack(nextTrack);
  localCallStream.addTrack(nextTrack);
  localVideo.srcObject=localCallStream;
  localVideo.muted=true;localVideo.playsInline=true;
  await localVideo.play().catch(()=>{});
  currentCameraFacing=next;
  button.title=next==="environment"?"Switch to front camera":"Switch to rear camera";
  button.setAttribute("aria-label",button.title);
 }catch(error){
  // Restore the previous camera if the requested camera cannot be opened.
  try{
   const restoreStream=await getCallVideoStream(previousFacing,false);
   const restoredTrack=restoreStream.getVideoTracks()[0];
   if(restoredTrack){
    await sender.replaceTrack(restoredTrack);
    localCallStream.addTrack(restoredTrack);
    localVideo.srcObject=localCallStream;
    await localVideo.play().catch(()=>{});
    currentCameraFacing=previousFacing;
   }
  }catch(restoreError){console.warn("Could not restore previous camera",restoreError)}
  notice("Could not switch camera: "+(error.message||"The phone could not start that camera."),"error");
 }finally{button.disabled=false}
}
function watchCallSignals(callId,role){
 if(stopCallSignals)stopCallSignals();
 stopCallSignals=onSnapshot(collection(db,"calls",callId,"signaling"),async snap=>{
  for(const change of snap.docChanges()){
   if(change.type!=="added"||processedSignals.has(change.doc.id))continue;
   processedSignals.add(change.doc.id);
   const signal=change.doc.data();
   if(signal.senderId===me.uid)continue;
   try{
    if(signal.kind==="answer"&&role==="caller"&&peerConnection&&!peerConnection.currentRemoteDescription){
     await peerConnection.setRemoteDescription(new RTCSessionDescription(signal.payload));
     setCallState("Connecting…");
    }else if(signal.kind==="upgrade-offer"&&role==="callee"&&peerConnection){
     if(activeCallType!=="video"){
      setCallState("Switching to video…");
      await peerConnection.setRemoteDescription(new RTCSessionDescription(signal.payload));
      const cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"user"}},audio:false});
      const cameraTrack=cameraStream.getVideoTracks()[0];
      if(!cameraTrack)throw new Error("Camera did not provide a video track.");
      localCallStream.addTrack(cameraTrack);
      peerConnection.addTrack(cameraTrack,localCallStream);
      localVideo.srcObject=localCallStream;localVideo.style.display="block";localVideo.muted=true;localVideo.playsInline=true;
      await localVideo.play().catch(()=>{});
      activeCallType="video";callOverlay.dataset.callType="video";callOverlay.classList.add("video-call-preview-ready");
      await updateDoc(doc(db,"calls",activeCallId),{callType:"video",updatedAt:serverTimestamp()});
     }
     const upgradeAnswer=await peerConnection.createAnswer();
     await peerConnection.setLocalDescription(upgradeAnswer);
     await addDoc(collection(db,"calls",activeCallId,"signaling"),{senderId:me.uid,recipientId:signal.senderId,kind:"upgrade-answer",payload:peerConnection.localDescription.toJSON(),createdAt:serverTimestamp()});
     callButtons("active");setCallState("Video connected");
    }else if(signal.kind==="upgrade-answer"&&role==="caller"&&peerConnection){
     await peerConnection.setRemoteDescription(new RTCSessionDescription(signal.payload));
     activeCallType="video";callOverlay.dataset.callType="video";callOverlay.classList.add("video-call-preview-ready");
     await updateDoc(doc(db,"calls",activeCallId),{callType:"video",updatedAt:serverTimestamp()});
     callButtons("active");setCallState("Video connected");
    }else if(signal.kind==="ice"&&signal.payload){
     if(peerConnection?.remoteDescription)await peerConnection.addIceCandidate(new RTCIceCandidate(signal.payload));
     else queuedIceCandidates.push(signal.payload);
    }
   }catch(e){console.warn("Could not process call signal",e)}
  }
 },e=>{setCallState("Call signalling error: "+e.message)});
}
function watchCallDocument(callId){
 if(stopCallDoc)stopCallDoc();
 stopCallDoc=onSnapshot(doc(db,"calls",callId),snap=>{
  if(!snap.exists()){clearCallUi();return}
  const data=snap.data();
  if(["rejected","ended"].includes(data.status)){
   stopDirectoryRingtone();
   setCallState(data.status==="rejected"?"Call declined":"Call ended");
   setTimeout(()=>{if(activeCallId===callId)clearCallUi()},900);
  }else if(data.status==="accepted"&&activeCallRole==="caller"){stopDirectoryRingtone();startCallTimer();}
 },e=>setCallState("Call status error: "+e.message));
}
async function startLiveCall(type){
 if(callBusy||!activeId||!activeData||!me)return;
 const peer=(activeData.participants||[]).find(uid=>uid!==me.uid);
 if(!peer){notice("This conversation does not have another participant.","error");return}
 callBusy=true;
 activeCallId=null;activeCallType=type;activeCallRole="caller";
 activeCallParticipants=[me.uid,peer];incomingCallData=null;
 callTitle.textContent=(type==="video"?"Video":"Voice")+" call";
 setCallState("Checking conversation access…");
 callButtons("active");callUi(true);
 $("gbdEndCall").disabled=true;
 playDirectoryTone(type,true);
 setCallAvatar(peer,"Contact");
 let callCreateTimeout=null;
 try{
  if(!auth.currentUser||auth.currentUser.uid!==me.uid)throw new Error("Your signed-in Firebase account does not match the active member account. Sign out and sign in again.");
  const conversationSnap=await getDoc(doc(db,"conversations",activeId));
  if(!conversationSnap.exists())throw new Error("The active conversation document was not found in Firestore. Reopen this chat and try again.");
  const serverParticipants=conversationSnap.data()?.participants;
  if(!Array.isArray(serverParticipants)||!serverParticipants.includes(me.uid)||!serverParticipants.includes(peer)){
   throw new Error("The conversation's Firestore participants do not include both call members. Reopen the correct conversation; no call was created.");
  }
  setCallState("Contacting Firebase call service…");
  let callCreateTimedOut=false;
  const createCallPromise=addDoc(collection(db,"calls"),{
   conversationId:activeId,callerId:me.uid,calleeId:peer,
   callerName:me.displayName||me.email||"Member",calleeName:nameFor(activeData)||"Member",
   participants:[me.uid,peer],callType:type,status:"ringing",
   createdAt:serverTimestamp()
  });
  const guardedCallCreatePromise=createCallPromise.then(async ref=>{
   if(callCreateTimedOut){
    try{
     await updateDoc(doc(db,"calls",ref.id),{status:"ended",updatedAt:serverTimestamp()});
     console.warn("A call document created after the 20-second timeout was immediately closed.",ref.id);
    }catch(cleanupError){
     console.error("A late-created call could not be closed; check the calls rules.",ref.id,cleanupError);
    }
   }
   return ref;
  });
  const ref=await Promise.race([
   guardedCallCreatePromise,
   new Promise((_,reject)=>{callCreateTimeout=setTimeout(()=>{
    callCreateTimedOut=true;
    reject(new Error("The conversation check passed, but Firestore did not confirm creating the call document within 20 seconds. Check the calls rule or Firebase connection."));
   },20000)})
  ]);
  if(callCreateTimeout)clearTimeout(callCreateTimeout);
  activeCallId=ref.id;
  $("gbdEndCall").disabled=false;
  const pushPromise=sendIncomingCallPush(peer,type,ref.id).then(pushResult=>{
   console.log("Incoming call push result",pushResult);
  }).catch(pushError=>{
   console.warn("Incoming call push could not be sent",pushError);
   notice("Call started, but the recipient's push alert could not be delivered: "+(pushError?.message||"Unknown notification error")+". They may still see the call while Messages is open.","error");
  });
  setCallState("Ringing…");
  await acquireCallMedia(type);
  await setupPeerConnection({callType:type});
  watchCallDocument(ref.id);watchCallSignals(ref.id,"caller");
  const offer=await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  await setDoc(doc(db,"calls",ref.id,"signaling","offer"),{
   senderId:me.uid,recipientId:peer,kind:"offer",
   payload:peerConnection.localDescription.toJSON(),createdAt:serverTimestamp()
  });
  await pushPromise;
 }catch(e){
  if(callCreateTimeout)clearTimeout(callCreateTimeout);
  console.error("GBD call start failed",e?.code||"",e);
  if(activeCallId)updateDoc(doc(db,"calls",activeCallId),{status:"ended",updatedAt:serverTimestamp()}).catch(()=>{});
  stopDirectoryRingtone();
  stopCallTimer();
  stopCallResources();
  callOverlay.classList.remove("video-call-connected","video-call-preview-ready");
  $("gbdEndCall").disabled=false;
  callButtons("active");
  const detail=(e?.code?" ["+e.code+"] ":"")+(e.message||"Please check your connection and permissions.");
  setCallState("Could not start: "+detail);
  notice("Call could not start: "+detail,"error");
 }finally{callBusy=false}
}

/* Delegated call-button handling survives chat-header re-renders and late setup errors. */
document.addEventListener("click",event=>{
 const button=event.target.closest("#voiceCallButton,#videoCallButton");
 if(!button)return;
 event.preventDefault();
 event.stopImmediatePropagation();
 const kind=button.id==="videoCallButton"?"video":"voice";
 if(!activeId||!activeData||!me){
  notice("Open a conversation with another member before starting a call.","error");
  return;
 }
 startLiveCall(kind);
},true);

function waitForCallOffer(callId,timeoutMs=25000){
 return new Promise((resolve,reject)=>{
  const offerRef=doc(db,"calls",callId,"signaling","offer");
  let settled=false,unsubscribe=()=>{};
  const finish=(error,value)=>{
   if(settled)return;
   settled=true;clearTimeout(timer);unsubscribe();
   if(error)reject(error);else resolve(value);
  };
  const timer=setTimeout(()=>finish(new Error("The caller's call setup took too long. Please ask them to call again.")),timeoutMs);
  unsubscribe=onSnapshot(offerRef,snapshot=>{
   if(snapshot.exists())finish(null,snapshot.data());
  },error=>finish(error));
 });
}
async function acceptLiveCall(){
 if(!incomingCallData||callBusy)return;
 stopDirectoryRingtone();
 callBusy=true;
 const data=incomingCallData,callId=activeCallId;
 try{
  activeCallType=data.callType;activeCallRole="callee";activeCallParticipants=data.participants||[];
  await acquireCallMedia(data.callType);
  await setupPeerConnection(data);
  // The caller publishes the ringing document before media and TURN setup.
  // Wait for the offer instead of failing if the recipient answers quickly.
  const offerData=await waitForCallOffer(callId,25000);
  await peerConnection.setRemoteDescription(new RTCSessionDescription(offerData.payload));
  const answer=await peerConnection.createAnswer();
  await peerConnection.setLocalDescription(answer);
  await setDoc(doc(db,"calls",callId,"signaling","answer"),{
   senderId:me.uid,recipientId:data.callerId,kind:"answer",
   payload:peerConnection.localDescription.toJSON(),createdAt:serverTimestamp()
  });
  await updateDoc(doc(db,"calls",callId),{status:"accepted",acceptedAt:serverTimestamp(),updatedAt:serverTimestamp()});
  watchCallDocument(callId);watchCallSignals(callId,"callee");
  callTitle.textContent=callTitle.textContent||"Caller";
  startCallTimer();callButtons("active");
 }catch(e){
  notice("Could not accept the call: "+e.message,"error");
  updateDoc(doc(db,"calls",callId),{status:"ended",updatedAt:serverTimestamp()}).catch(()=>{});
  clearCallUi();
 }finally{callBusy=false}
}
async function rejectLiveCall(){
 if(!activeCallId)return;
 const id=activeCallId;
 try{await updateDoc(doc(db,"calls",id),{status:"rejected",updatedAt:serverTimestamp()})}catch(e){notice("Could not decline call: "+e.message,"error")}
 clearCallUi();
}
async function endLiveCall(){
 if(!activeCallId){clearCallUi();return}
 const id=activeCallId;
 try{await updateDoc(doc(db,"calls",id),{status:"ended",updatedAt:serverTimestamp()})}catch(e){notice("Call ended locally; status could not sync: "+e.message,"error")}
 clearCallUi();
}
$("gbdMinimizeCall").addEventListener("click",()=>{if(!activeCallId)return;const minimized=callOverlay.classList.toggle("minimized");$("gbdMinimizeCall").textContent=minimized?"□":"⌄";$("gbdMinimizeCall").setAttribute("aria-label",minimized?"Return to full call":"Minimize call");$("gbdMinimizeCall").title=minimized?"Return to full call":"Return to chat while keeping call active";document.documentElement.classList.toggle("gbd-call-open",!minimized);document.body.classList.toggle("gbd-call-open",!minimized)});
$("gbdAcceptCall").addEventListener("click",acceptLiveCall);
$("gbdRejectCall").addEventListener("click",rejectLiveCall);
$("gbdEndCall").addEventListener("click",endLiveCall);
function updateCallToggle(button,enabled,onTitle,offTitle){
 button.classList.toggle("is-muted",!enabled);
 button.setAttribute("aria-pressed",String(!enabled));
 button.title=enabled?onTitle:offTitle;
 button.setAttribute("aria-label",button.title);
}
function updateSpeakerToggle(enabled){speakerOutputActive=!!enabled;const button=$("gbdSpeakerCall");button.classList.toggle("is-muted",!speakerOutputActive);button.setAttribute("aria-pressed",String(speakerOutputActive));button.title=speakerOutputActive?"Turn speaker off":"Turn speaker on";button.setAttribute("aria-label",button.title)}
$("gbdMuteCall").addEventListener("click",()=>{
 const track=localCallStream?.getAudioTracks().find(item=>item.readyState==="live");
 if(!track){notice("The microphone is not available. Check microphone permission and reconnect the call.","error");return}
 track.enabled=!track.enabled;
 updateCallToggle($("gbdMuteCall"),track.enabled,"Mute microphone","Unmute microphone");
});
$("gbdSpeakerCall").addEventListener("click",async()=>{
 try{
  remoteVideo.muted=false;remoteVideo.volume=1;await remoteVideo.play();
  if(typeof remoteVideo.setSinkId!=="function"){
   notice("Speaker switching is not supported by this phone's browser. Call audio is active; use your phone's call audio menu and choose Speaker.","info");return;
  }
  if(speakerOutputActive){
   await remoteVideo.setSinkId("");updateSpeakerToggle(false);
   notice("Call audio returned to the phone's default output.","success");return;
  }
  if(typeof navigator.mediaDevices?.selectAudioOutput!=="function"){
   notice("This browser cannot show an audio-output picker. Use your phone's call audio menu and choose Speaker.","info");return;
  }
  const output=await navigator.mediaDevices.selectAudioOutput();
  if(!output?.deviceId)return;
  await remoteVideo.setSinkId(output.deviceId);updateSpeakerToggle(true);
  notice("Call audio routed to "+(output.label||"the selected output")+". Tap Speaker again to return to the default output.","success");
 }catch(error){notice("Could not change the call audio output: "+(error.message||"Check your phone's audio settings."),"error")}
});
$("gbdCameraCall").addEventListener("click",()=>{
 const track=localCallStream?.getVideoTracks().find(item=>item.readyState==="live");
 if(!track){notice("The camera is not available in this call. Switch to video or check camera permission.","error");return}
 track.enabled=!track.enabled;
 updateCallToggle($("gbdCameraCall"),track.enabled,"Turn camera off","Turn camera on");
});
$("gbdSwapVideoViews").addEventListener("click",()=>{if(activeCallType!=="video"||!callOverlay.classList.contains("video-call-connected"))return;callOverlay.classList.toggle("swap-video-views");});
$("gbdSwitchCameraCall").addEventListener("click",()=>{
 if(activeCallType!=="video"){notice("Camera switching is available during a video call.","info");return}
 if(!peerConnection||!localCallStream?.getVideoTracks().length){notice("The video connection is not ready yet. Wait for the camera preview and try again.","info");return}
 switchLiveCallCamera();
});
$("gbdUpgradeVideoCall").addEventListener("click",()=>{
 if(activeCallType==="video"){notice("Your call is already using video.","info");return}
 if(!activeCallId||!peerConnection||!localCallStream){notice("The voice call is still connecting. Try again once it is connected.","info");return}
 switchLiveCallToVideo();
});

let messageSoundPrefs={voice:"classic",video:"soft",message:"digital",volume:70},ringTimer=null,ringContext=null,seenMessageSnapshot=false;
try{const cached=JSON.parse(localStorage.getItem("gbd-sounds")||"null");if(cached)messageSoundPrefs={...messageSoundPrefs,...cached}}catch{}
function stopDirectoryRingtone(){if(ringTimer){clearInterval(ringTimer);ringTimer=null}try{ringContext?.close()}catch{}ringContext=null}
function playDirectoryTone(kind,repeat=false){
 stopDirectoryRingtone();const choice=messageSoundPrefs[kind]||"silent",volume=Number(messageSoundPrefs.volume??70);if(choice==="silent"||volume<=0)return;
 const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;ringContext=new AC();const ctx=ringContext;
 const patterns={classic:[[660,0],[880,260],[660,560],[880,820]],soft:[[523,0],[659,260],[784,520]],digital:[[880,0],[1175,150],[988,300],[1320,470]],chime:[[784,0],[1046,300],[1318,600]],urgent:[[880,0],[880,180],[660,420],[880,600],[880,780]],marimba:[[523,0],[659,180],[784,360],[1046,540]],bell:[[1046,0],[1318,360],[1568,720]],pulse:[[440,0],[660,160],[440,320],[660,480],[440,640]],radar:[[440,0],[554,180],[659,360],[784,540],[988,720]],festive:[[659,0],[784,180],[988,360],[784,540],[1046,720]],piano:[[523,0],[659,240],[784,480],[659,720]],alert:[[988,0],[988,140],[1318,330],[988,470],[1568,660]]},seq=patterns[choice]||patterns.classic;
 const play=()=>seq.forEach(([freq,delay])=>{const t=ctx.currentTime+delay/1000,o=ctx.createOscillator(),g=ctx.createGain();o.type="sine";o.frequency.value=freq;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(Math.min(.75,volume/100*.75),t+.025);g.gain.exponentialRampToValueAtTime(.001,t+.24);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+.21)});
 play();if(repeat)ringTimer=setInterval(()=>{if(ringContext===ctx)play()},1800);else setTimeout(()=>{if(ringContext===ctx)stopDirectoryRingtone()},1250);
}
async function loadDirectorySoundPrefs(){try{const p=await getDoc(doc(db,"users",me.uid));const prefs=p.exists()?p.data().preferences?.sounds:null;if(prefs){messageSoundPrefs={...messageSoundPrefs,...prefs};localStorage.setItem("gbd-sounds",JSON.stringify(messageSoundPrefs))}}catch(e){console.warn("Sound preferences unavailable",e)}}

let inboxSnapshotReady=false,previousUnreadCounts=new Map();
function updateNotificationPermissionUI(){
 const button=$("enableMessageNotifications"),status=$("messageNotificationStatus");
 if(!button||!status)return;
 button.textContent="🔔";button.setAttribute("aria-label","Notifications");button.title="Notifications";
 if(!("Notification" in window)){button.disabled=true;status.textContent="Browser notifications are not supported on this device.";return}
 if(Notification.permission==="denied"){button.disabled=true;button.title="Notifications are blocked. Allow them in your phone browser settings.";status.textContent="Notifications are blocked. Allow them in your browser or phone settings."}
 else if(callPushReady){button.disabled=true;button.title="Notifications enabled";status.textContent="Call and message notifications are enabled on this phone."}
 else if(Notification.permission==="granted"){button.disabled=false;button.title="Finish notification setup";status.textContent="Finish registering this phone for incoming call alerts."}
 else{button.disabled=false;button.title="Turn on notifications";status.textContent="Tap the bell to enable message and call alerts on this device."}
}
$("enableMessageNotifications")?.addEventListener("click",async()=>{
 const button=$("enableMessageNotifications"),status=$("messageNotificationStatus");
 if(button)button.disabled=true;
 if(status)status.textContent="Setting up call notifications…";
 try {
  await enableCallPushNotifications();
  if(status)status.textContent="Call and message notifications are enabled on this phone.";
  if(button)button.textContent="Notifications enabled";
 } catch(e) {
  console.warn("Push notification setup failed",e);
  if(status)status.textContent=e.message||"Could not enable notifications.";
 } finally {
  if(button)button.disabled=Notification.permission==="denied";
 }
});
updateNotificationPermissionUI();
if("serviceWorker" in navigator)navigator.serviceWorker.register("/service-worker.js").catch(e=>console.warn("Notification service worker registration failed",e));
async function notifyMessagePush(conversationId,messageId){
 try{
  const user=auth.currentUser;
  if(!user||!conversationId||!messageId)return;
  const idToken=await user.getIdToken();
  const response=await fetch(GBD_CALL_WORKER+"/notify-message",{
   method:"POST",
   headers:{"Content-Type":"application/json"},
   body:JSON.stringify({idToken,conversationId,messageId})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.success!==true){
   console.warn("Message push notification was not accepted:",result.error||result.message||response.status);
  }
 }catch(error){
  console.warn("Message push notification failed:",error);
 }
}
function notifyForIncomingConversation(conversation){
 if(!conversation||(conversation.id===activeId&&!document.hidden))return;
 if(getConversationPrefs(conversation.id).muted===true)return;
 const unread=Number(conversation.unreadCounts?.[me.uid]||0);
 if(!inboxSnapshotReady)return;
 const previous=previousUnreadCounts.get(conversation.id)||0;
 if(unread<=previous)return;
 if(document.hidden&&"Notification" in window&&Notification.permission==="granted"&&"serviceWorker" in navigator){
  const title=conversation.conversationType==="member"?nameFor(conversation):(conversation.businessName||nameFor(conversation));
  navigator.serviceWorker.ready.then(registration=>registration.showNotification("New message from "+title,{
   body:conversation.lastMessage||"You have a new message.",
   icon:"/gbd-app-icon.svg",
   badge:"/gbd-app-icon.svg",
   tag:"gbd-message-"+conversation.id,
   renotify:false,
   data:{url:"/messages.html?conversation="+encodeURIComponent(conversation.id),notificationType:"incoming-message",conversationId:conversation.id}
  })).catch(error=>console.warn("Message notification unavailable",error));
 }else if(!document.hidden){
  playDirectoryTone("message",false);
 }
}
let stopPeerPresence=null,stopMyPresence=null,onlineMembers=new Set();

function setupChatContactDetails(conversation){
 const peer=(conversation.participants||[]).find(uid=>uid!==me.uid);
 const toggle=$("chatDetailsToggle");if(!toggle)return;
 const panel=document.createElement("section");panel.className="chat-contact-details";panel.id="chatContactDetails";panel.setAttribute("aria-label","Contact details");
 const title=document.createElement("strong");title.textContent="Contact details";
 const info=document.createElement("p");info.className="details-muted";info.textContent="Loading public profile information…";
 panel.append(title,info);$("chatHead").appendChild(panel);
 toggle.setAttribute("aria-expanded","false");
 toggle.addEventListener("click",()=>{const open=panel.classList.toggle("open");toggle.setAttribute("aria-expanded",String(open))});
 const addLine=(label,value)=>{if(typeof value!=="string"||!value.trim())return;const line=document.createElement("p");const b=document.createElement("b");b.textContent=label+": ";line.append(b,document.createTextNode(value.trim()));panel.appendChild(line)};
 const collectionName=conversation.conversationType==="member"?"publicProfiles":"businesses";
 const target=conversation.conversationType==="member"?peer:conversation.businessId;
 if(!target){info.textContent="Contact information is not available.";return}
 getDoc(doc(db,collectionName,target)).then(snap=>{
  if(!snap.exists()){info.textContent="No public details have been shared.";return}
  const d=snap.data();info.remove();
  if(conversation.conversationType==="member"){
   addLine("About",d.bio||d.about);
   addLine("Location",[d.city,d.country].filter(v=>typeof v==="string"&&v.trim()).join(", ")||d.location);
  }else{
   addLine("About",d.description||d.bio);
   addLine("Location",[d.city,d.country].filter(v=>typeof v==="string"&&v.trim()).join(", ")||d.address||d.location);
   addLine("Category",d.category||d.businessCategory);
  }
  if(panel.children.length===1){const empty=document.createElement("p");empty.className="details-muted";empty.textContent="No additional public details have been shared.";panel.appendChild(empty)}
 }).catch(()=>{info.textContent="Contact details could not be loaded right now."});
}
function setupChatContactAvatar(conversation){
 const peer=(conversation.participants||[]).find(uid=>uid!==me.uid);
 const button=$("chatPeerProfile");if(!button)return;
 const avatar=document.createElement("span");avatar.className="chat-contact-avatar";avatar.dataset.onlineUid=peer||"";avatar.setAttribute("aria-hidden","true");applyOnlineDot(avatar,onlineMembers.has(peer));
 avatar.textContent=(button.textContent||"M").trim().charAt(0).toUpperCase()||"M";
 const identity=button.closest(".chat-peer-identity");if(identity)identity.insertAdjacentElement("beforebegin",avatar);else button.insertAdjacentElement("beforebegin",avatar);
 if(!peer)return;
 getDoc(doc(db,"publicProfiles",peer)).then(snap=>{
  if(!snap.exists())return;
  const profile=snap.data(),photo=profile.profilePhoto||profile.photoURL||profile.avatarUrl;
  if(typeof photo==="string"&&/^https:\/\//i.test(photo)){
   const img=document.createElement("img");img.src=photo;img.alt="";img.loading="lazy";img.referrerPolicy="no-referrer";
   img.style.cssText="width:100%;height:100%;object-fit:cover;border-radius:50%";
   img.onerror=()=>{img.remove()};avatar.prepend(img);applyOnlineDot(avatar,onlineMembers.has(peer));
  }
 }).catch(()=>{});
}
function updateChatPeerPresence(){
 const peer=(activeData?.participants||[]).find(uid=>uid!==me.uid);
 const online=!!peer&&onlineMembers.has(peer);
 const avatar=document.querySelector("#chatHead .chat-contact-avatar");
 if(avatar){avatar.dataset.onlineUid=peer||"";applyOnlineDot(avatar,online)}
 const status=$("chatPeerPresence");
 if(status){status.textContent=online?"Online":"";status.hidden=!online;status.classList.toggle("is-online",online);status.classList.toggle("is-offline",false)}
}
function setupPeerPresence(conversation){
 if(stopPeerPresence){stopPeerPresence();stopPeerPresence=null}
 activeData=conversation;
 updateChatPeerPresence();
}


const pendingIncomingCallIds=new Set();
async function recordMissedCallInDM(data,id,kind,role){
 const conversationId=String(data.conversationId||"");
 if(!conversationId||!me?.uid||!["caller","callee"].includes(role))return;
 try{
  const audienceUid=role==="caller"?data.callerId:data.calleeId;
  if(audienceUid!==me.uid)return;
  const messageRef=doc(db,"conversations",conversationId,"messages","call-"+id+"-"+role);
  const existing=await getDoc(messageRef);
  if(existing.exists())return;
  const peerName=role==="caller"?(data.calleeName||"the recipient"):(data.callerName||"the caller");
  const text=role==="caller"?"You called "+peerName+" — no answer":"Missed "+kind+" call from "+peerName;
  const batch=writeBatch(db);
  batch.set(messageRef,{senderId:me.uid,senderName:(me.displayName||me.email||"Member").slice(0,100),text,callEvent:true,callAudienceUid:me.uid,callDirection:role,callPeerName:peerName,callType:kind,callStatus:"missed",callId:id,createdAt:serverTimestamp()});
  batch.update(doc(db,"conversations",conversationId),{lastMessage:"📞 "+text,lastMessageAt:serverTimestamp()});
  await batch.commit();
 }catch(error){console.warn("Missed call could not be added to conversation history:",error)}
}
function showMissedCallAlert(data,id){
 const kind=data.callType==="video"?"video":"voice";
 void recordMissedCallInDM(data,id,kind,"callee");
 let seen=false;
 try{seen=localStorage.getItem("gbd-missed-call-"+id)==="1"}catch{}
 if(seen)return;
 try{localStorage.setItem("gbd-missed-call-"+id,"1")}catch{}
 notice("Missed "+kind+" call. Open the conversation in Messages to call back.","");
 if("Notification" in window&&Notification.permission==="granted"&&document.hidden){
  const title="Missed "+kind+" call";
  const body="You have a missed call in Global Business Directory.";
  if("serviceWorker" in navigator)navigator.serviceWorker.ready.then(reg=>reg.showNotification(title,{body,tag:"gbd-missed-"+id,data:{url:"/messages.html"}})).catch(e=>console.warn("Missed call notification unavailable",e));
  else try{new Notification(title,{body})}catch(e){}
 }
}
function watchIncomingCalls(){
 onSnapshot(query(collection(db,"calls"),where("participants","array-contains",me.uid)),snap=>{
  snap.docChanges().forEach(change=>{
   const data=change.doc.data(),id=change.doc.id;
   const isCaller=data.callerId===me.uid,isCallee=data.calleeId===me.uid;
   if(!isCaller&&!isCallee)return;
   if(data.status==="ended"&&!data.acceptedAt){
    const created=data.createdAt?.toMillis?.()||0;
    if(!created||Date.now()-created<30*24*60*60*1000){
     const kind=data.callType==="video"?"video":"voice";
     void recordMissedCallInDM(data,id,kind,isCaller?"caller":"callee");
     if(isCallee)showMissedCallAlert(data,id);
    }
    pendingIncomingCallIds.delete(id);
    if(activeCallId===id)stopDirectoryRingtone();
   }
   if(isCallee&&change.type==="added"&&data.status==="ringing")pendingIncomingCallIds.add(id);
   if(isCallee&&data.status==="accepted"||isCallee&&data.status==="rejected")pendingIncomingCallIds.delete(id);
   if(data.status!=="ringing"||!isCallee||activeCallId||callBusy)return;
   activeCallId=id;activeCallType=data.callType;activeCallRole="callee";activeCallParticipants=data.participants||[];incomingCallData=data;
   callTitle.textContent="Incoming "+(data.callType==="video"?"video":"voice")+" call";
   setCallAvatar(data.callerId,"Caller");
   notifyIncomingCall(data,id);
   playDirectoryTone(data.callType==="video"?"video":"voice",true);
   setCallState("Someone is calling you");callButtons("incoming");callUi(true);
  });
 },e=>console.warn("Incoming call listener failed",e));
}
function notice(t,type=""){const n=$("notice");n.textContent=t;n.className="notice"+(type?" "+type:"")}
function nameFor(c){if(c.conversationType==="member")return c.customerId===me.uid?(c.ownerName||"Member"):(c.customerName||"Member");return c.customerId===me.uid?(c.ownerName||"Business owner"):(c.customerName||"Customer")}
function dateText(ts){try{return ts?.toDate?ts.toDate().toLocaleString(): ""}catch{return""}}
async function loadFollowedPeople(){
const host=$("followedList");if(!host||!me)return;host.replaceChildren();
try{
const followsSnap=await getDocs(collection(db,"users",me.uid,"following"));
const people=await Promise.all(followsSnap.docs.map(async d=>{
const relationship=d.data()||{},uid=relationship.targetType==="user"?relationship.targetId:null;
if(!uid||uid===me.uid)return null;
try{const p=await getDoc(doc(db,"publicProfiles",uid));return p.exists()?{uid,...p.data()}:null}catch{return null}
}));
followedPeople=people.filter(Boolean).sort((a,b)=>(a.displayName||"Member").localeCompare(b.displayName||"Member"));
if(!followedPeople.length){const empty=document.createElement("div");empty.className="followed-empty";empty.textContent="People you follow will appear here. Discover members to follow.";host.appendChild(empty);return}
followedPeople.forEach(person=>{
const card=document.createElement("div");card.className="followed-person";
const avatar=document.createElement("div");avatar.className="followed-avatar";
if(typeof person.profilePhoto==="string"&&/^https:\/\//i.test(person.profilePhoto)){const img=document.createElement("img");img.src=person.profilePhoto;img.alt="";img.loading="lazy";avatar.appendChild(img)}else avatar.textContent=(person.displayName||"M").trim().charAt(0).toUpperCase();
avatar.dataset.onlineUid=person.uid;applyOnlineDot(avatar,onlineMembers.has(person.uid));
const name=document.createElement("div");name.className="followed-name";name.textContent=person.displayName||"Member";addOwnerCheck(name,person.uid);name.title=name.textContent;
const button=document.createElement("button");button.type="button";button.className="followed-message";button.textContent="Message";
button.addEventListener("click",async()=>{button.disabled=true;button.textContent="Opening…";try{const c=await startForMember(person.uid);await openConversation(c.id,c)}catch(e){notice("Could not open this member: "+e.message,"error")}finally{button.disabled=false;button.textContent="Message"}});
card.append(avatar,name,button);host.appendChild(card)
})
}catch(e){const empty=document.createElement("div");empty.className="followed-empty";empty.textContent="Could not load followed members: "+e.message;host.appendChild(empty)}
}
function getConversationPrefs(id){return conversationPrefs[id]||{}}
async function saveConversationPreference(id,patch){if(!me||!id)throw new Error("Sign in and open a conversation first.");const allowed={};for(const key of ["archived","muted","pinned"]){if(Object.prototype.hasOwnProperty.call(patch,key))allowed[key]=!!patch[key]}await setDoc(doc(db,"users",me.uid,"conversationPrefs",id),{...allowed,updatedAt:serverTimestamp()},{merge:true});conversationPrefs={...conversationPrefs,[id]:{...getConversationPrefs(id),...allowed}};renderInbox()}
function inboxDraftText(id){try{return me?localStorage.getItem("gbd-chat-draft-"+me.uid+"-"+id)||"":""}catch{return""}}
function updateInboxFilterTabs(){const tabs=$("inboxFilterTabs");if(!tabs)return;const rows=conversations.filter(c=>showArchivedConversations?getConversationPrefs(c.id).archived===true:getConversationPrefs(c.id).archived!==true);const counts={all:rows.length,unread:rows.filter(c=>Number(c.unreadCounts?.[me.uid]||0)>0).length,pinned:rows.filter(c=>getConversationPrefs(c.id).pinned===true).length,drafts:rows.filter(c=>!!inboxDraftText(c.id).trim()).length};tabs.querySelectorAll("[data-inbox-filter]").forEach(b=>{const key=b.dataset.inboxFilter,active=activeInboxFilter===key;b.textContent=({all:"All",unread:"Unread",pinned:"Pinned",drafts:"Drafts"}[key]||key)+" ("+counts[key]+")";b.setAttribute("aria-pressed",String(active));b.style.background=active?"#1877F2":"#fff";b.style.color=active?"#fff":"#475467";b.style.borderColor=active?"#1877F2":"#D8E1EC"})}
function updateMobileMessagesBadge(){const nav=document.querySelector(".gbd-mobile-nav");if(!nav||!me)return;const link=[...nav.querySelectorAll("a")].find(a=>/messages\\.html(?:$|[?#])/.test(a.getAttribute("href")||""));if(!link)return;const count=conversations.filter(c=>getConversationPrefs(c.id).archived!==true).reduce((sum,c)=>sum+Math.max(0,Number(c.unreadCounts?.[me.uid]||0)),0);let badge=link.querySelector(".gbd-mobile-unread-badge");if(count>0){if(!badge){badge=document.createElement("span");badge.className="gbd-mobile-unread-badge";badge.setAttribute("aria-hidden","true");link.appendChild(badge)}badge.textContent=count>99?"99+":String(count);link.setAttribute("aria-label","Messages, "+count+" unread messages")}else{badge?.remove();link.setAttribute("aria-label","Messages")}}
function inboxRelativeTime(ts){try{const ms=ts?.toMillis?ts.toMillis():ts?.toDate?ts.toDate().getTime():0;if(!ms)return"";const delta=Math.max(0,Date.now()-ms),mins=Math.floor(delta/60000);if(mins<1)return"now";if(mins<60)return mins+"m";const hours=Math.floor(mins/60);if(hours<24)return hours+"h";const d=new Date(ms),today=new Date();const yesterday=new Date();yesterday.setDate(today.getDate()-1);if(d.toDateString()===yesterday.toDateString())return"Yesterday";if(d.getFullYear()===today.getFullYear())return d.toLocaleDateString(undefined,{month:"short",day:"numeric"});return d.toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"})}catch{return""}}
function buildThreeDotMenu(buttons,label){
 const wrap=document.createElement("div");wrap.className="action-menu-wrap";
 const trigger=document.createElement("button");trigger.type="button";trigger.className="action-menu-trigger";trigger.textContent="⋮";trigger.setAttribute("aria-label",label);trigger.title=label;trigger.setAttribute("aria-expanded","false");
 const popup=document.createElement("div");popup.className="action-menu-popup";popup.setAttribute("role","group");popup.setAttribute("aria-label",label+" actions");
 const labels={"action-save":"Save message","action-copy":"Copy message","action-reply":"Reply to message","action-forward":"Forward message","action-translate":"Translate message","action-delete":"Delete message","action-unread":"Mark conversation as unread","action-archive":"Archive conversation","conversation-mute":"Mute conversation notifications","conversation-pin":"Pin conversation"};
 buttons.forEach(button=>{button.style.cssText="";const name=Object.entries(labels).find(([cls])=>button.classList.contains(cls))?.[1]||button.getAttribute("aria-label")||button.title||"More message options";button.setAttribute("title",name);button.setAttribute("aria-label",name);button.classList.add("action-menu-readable-label");button.appendChild(document.createTextNode(" "+name));popup.appendChild(button)});
 trigger.addEventListener("click",event=>{event.stopPropagation();const opening=!wrap.classList.contains("open");document.querySelectorAll(".action-menu-wrap.open").forEach(other=>{if(other!==wrap){other.classList.remove("open");other.querySelector(".action-menu-trigger")?.setAttribute("aria-expanded","false")}});wrap.classList.toggle("open",opening);trigger.setAttribute("aria-expanded",String(opening))});
 wrap.addEventListener("click",event=>event.stopPropagation());wrap.append(trigger,popup);
 return wrap;
}
document.addEventListener("click",()=>document.querySelectorAll(".action-menu-wrap.open").forEach(w=>{w.classList.remove("open");w.querySelector(".action-menu-trigger")?.setAttribute("aria-expanded","false")}));

function renderInbox(){updateMobileMessagesBadge();updateInboxFilterTabs();const host=$("conversationList");host.replaceChildren();if(!conversations.length){const p=document.createElement("div");p.className="empty";p.textContent="No conversations yet. Find a member or business and choose Message to start one.";host.appendChild(p);const actions=document.createElement("div");actions.className="inbox-empty-actions";[["members.html","Discover members"],["index.html","Browse businesses"]].forEach(([href,label])=>{const a=document.createElement("a");a.href=href;a.textContent=label;actions.appendChild(a)});host.appendChild(actions);return}
const term=$("conversationSearch").value.trim().toLowerCase();const visible=conversations.filter(c=>(showArchivedConversations?getConversationPrefs(c.id).archived===true:getConversationPrefs(c.id).archived!==true)&&[nameFor(c),c.businessName,c.lastMessage,c.customerName,c.ownerName,inboxDraftText(c.id)].some(v=>typeof v==="string"&&v.toLowerCase().includes(term))&&(activeInboxFilter==="all"||(activeInboxFilter==="unread"&&Number(c.unreadCounts?.[me.uid]||0)>0)||(activeInboxFilter==="pinned"&&getConversationPrefs(c.id).pinned===true)||(activeInboxFilter==="drafts"&&!!inboxDraftText(c.id).trim())));if(!visible.length){const p=document.createElement("div");p.className="empty";p.textContent=activeInboxFilter!=="all"?"No conversations in this filter yet.":"No conversations match your search.";host.appendChild(p);const clear=document.createElement("button");clear.type="button";clear.className="inbox-clear-search";clear.textContent=activeInboxFilter!=="all"?"Show all conversations":"Clear search";clear.addEventListener("click",()=>{$("conversationSearch").value="";if(activeInboxFilter!=="all"){activeInboxFilter="all";updateInboxFilterTabs()}renderInbox();$("conversationSearch").focus()});host.appendChild(clear);return}
visible.sort((a,b)=>{const ap=getConversationPrefs(a.id).pinned===true?1:0,bp=getConversationPrefs(b.id).pinned===true?1:0;const au=Number(a.unreadCounts?.[me.uid]||0)>0?1:0,bu=Number(b.unreadCounts?.[me.uid]||0)>0?1:0;return bp-ap||(inboxSortMode==="unread"?bu-au:0)||((b.lastMessageAt?.toMillis?.()||0)-(a.lastMessageAt?.toMillis?.()||0))});visible.forEach(c=>{const item=document.createElement("div");const unread=Number(c.unreadCounts?.[me.uid]||0);const pinned=getConversationPrefs(c.id).pinned===true;item.className="conversation"+(c.id===activeId?" active":"")+(unread>0?" has-unread":"");item.setAttribute("role","button");item.tabIndex=0;item.setAttribute("aria-label",(c.conversationType==="member"?nameFor(c):(c.businessName||nameFor(c)))+", "+(unread>0?unread+" unread messages":"no unread messages"));if(c.id===activeId)item.setAttribute("aria-current","true");const peerUid=(c.participants||[]).find(uid=>uid!==me.uid)||"";const contactRow=document.createElement("div");contactRow.className="inbox-contact-row";const contactAvatar=document.createElement("span");contactAvatar.className="inbox-contact-avatar";contactAvatar.dataset.onlineUid=c.conversationType==="member"?peerUid:"";contactAvatar.setAttribute("aria-hidden","true");contactAvatar.textContent=(nameFor(c)||"M").trim().charAt(0).toUpperCase()||"M";applyOnlineDot(contactAvatar,!!peerUid&&c.conversationType==="member"&&onlineMembers.has(peerUid));if(peerUid&&c.conversationType==="member"){getDoc(doc(db,"publicProfiles",peerUid)).then(profileSnap=>{if(!profileSnap.exists())return;const profile=profileSnap.data(),photo=profile.profilePhoto||profile.photoURL||profile.avatarUrl;if(typeof photo==="string"&&/^https:\/\//i.test(photo)){const img=document.createElement("img");img.src=photo;img.alt="";img.loading="lazy";img.style.cssText="width:100%;height:100%;object-fit:cover;border-radius:50%";img.onerror=()=>img.remove();contactAvatar.prepend(img);applyOnlineDot(contactAvatar,onlineMembers.has(peerUid))}}).catch(()=>{})}const title=document.createElement("strong");title.textContent=c.conversationType==="member"?nameFor(c):(c.businessName||nameFor(c));if(unread>0){const count=document.createElement("span");count.className="conversation-unread-count";count.textContent=unread>99?"99+":String(unread);count.setAttribute("aria-label",unread+" unread messages");count.style.cssText="display:inline-grid;place-items:center;min-width:19px;height:19px;padding:0 5px;margin-left:7px;border-radius:999px;background:#1877F2;color:#fff;font:700 10px/1 Arial,sans-serif;vertical-align:middle;box-sizing:border-box";title.appendChild(count)}if(pinned){const tag=document.createElement("span");tag.className="inbox-pinned-label";tag.textContent="Pinned";title.appendChild(tag)}if(c.conversationType==="member")addOwnerCheck(title,c.customerId===me.uid?c.ownerId:c.customerId);const identity=document.createElement("div");identity.className="inbox-contact-identity";identity.appendChild(title);if(c.conversationType==="member"){const onlineLabel=document.createElement("span");onlineLabel.className="inbox-contact-online";onlineLabel.dataset.onlineStatusUid=peerUid;onlineLabel.textContent="Online";onlineLabel.hidden=!onlineMembers.has(peerUid);identity.appendChild(onlineLabel)}else if(c.businessId)getDoc(doc(db,"businesses",c.businessId)).then(s=>{if(s.exists()&&s.data().verified===true){const b=document.createElement("span");b.className="verified-check";b.textContent="✓";b.setAttribute("role","img");b.setAttribute("aria-label","Verified business");b.style.cssText="display:inline-grid;place-items:center;width:16px;height:16px;margin-left:5px;vertical-align:middle;border-radius:50%;background:#1877F2;color:#fff;font:700 11px/1 Arial,sans-serif";title.appendChild(b)}}).catch(()=>{});const who=document.createElement("small");who.textContent=c.conversationType==="member"?"Private member conversation":(c.customerId===me.uid?"To: "+(c.ownerName||"Owner"):"Customer: "+(c.customerName||"Customer"));if(c.conversationType!=="member")addOwnerCheck(who,c.customerId===me.uid?c.ownerId:c.customerId);const draftText=inboxDraftText(c.id);const last=document.createElement("small");last.className="inbox-preview"+(draftText.trim()?" inbox-draft-preview":"");if(draftText.trim()){const draftTag=document.createElement("strong");draftTag.className="inbox-draft-label";draftTag.textContent="Draft · ";last.appendChild(draftTag);last.appendChild(document.createTextNode(draftText.trim().replace(/\\s+/g," ").slice(0,90)))}else last.textContent=c.lastMessage||"Conversation started";const isUnread=Number(c.unreadCounts?.[me.uid]||0)>0;const markUnread=document.createElement("button");markUnread.type="button";markUnread.textContent=isUnread?"✉":"✉";markUnread.className="conversation-action-icon action-unread";markUnread.setAttribute("aria-label",isUnread?"Already unread":"Mark unread");markUnread.title="Keep this conversation marked as unread";markUnread.style.cssText="float:right;border:1px solid #dbe4f0;border-radius:7px;background:#fff;color:#1877F2;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;margin-left:5px";markUnread.disabled=isUnread;markUnread.addEventListener("click",async ev=>{ev.stopPropagation();markUnread.disabled=true;try{await updateDoc(doc(db,"conversations",c.id),{["unreadCounts."+me.uid]:Math.max(1,Number(c.unreadCounts?.[me.uid]||0))});notice("Conversation marked as unread.","success")}catch(e){markUnread.disabled=false;notice("Could not mark conversation unread: "+e.message,"error")}});const archived=getConversationPrefs(c.id).archived===true;const archive=document.createElement("button");archive.type="button";archive.textContent=archived?"↩":"▣";archive.className="conversation-action-icon action-archive";archive.setAttribute("aria-label",archived?"Restore conversation":"Archive conversation");archive.style.cssText="float:right;border:1px solid #dbe4f0;border-radius:7px;background:#fff;color:#596579;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;margin-left:5px";archive.addEventListener("click",async ev=>{ev.stopPropagation();archive.disabled=true;try{await saveConversationPreference(c.id,{archived:!archived});notice(archived?"Conversation restored.":"Conversation archived. Find it under Show archived.","success")}catch(e){notice("Could not update archive setting: "+e.message,"error")}finally{archive.disabled=false}});const muted=getConversationPrefs(c.id).muted===true;const mute=document.createElement("button");mute.type="button";mute.className="conversation-mute";mute.textContent=muted?"🔔":"🔕";mute.classList.add("conversation-action-icon");mute.setAttribute("aria-label",muted?"Unmute conversation":"Mute conversation");mute.title=muted?"Turn message sounds back on":"Mute message sounds for this conversation";mute.setAttribute("aria-pressed",String(muted));mute.style.cssText="float:right;border:1px solid #dbe4f0;border-radius:7px;background:#fff;color:#596579;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;margin-left:5px";mute.addEventListener("click",async ev=>{ev.stopPropagation();mute.disabled=true;try{await saveConversationPreference(c.id,{muted:!muted})}catch(e){notice("Could not update mute setting: "+e.message,"error")}finally{mute.disabled=false}});const pin=document.createElement("button");pin.type="button";pin.className="conversation-pin";pin.textContent=pinned?"📌":"⌖";pin.classList.add("conversation-action-icon");pin.setAttribute("aria-label",pinned?"Unpin conversation":"Pin conversation");pin.title=pinned?"Remove from pinned conversations":"Keep this conversation at the top";pin.setAttribute("aria-pressed",String(pinned));pin.style.cssText="float:right;border:1px solid #dbe4f0;border-radius:7px;background:#fff;color:#1877F2;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer";pin.addEventListener("click",async ev=>{ev.stopPropagation();pin.disabled=true;try{await saveConversationPreference(c.id,{pinned:!pinned})}catch(e){notice("Could not update pinned conversation: "+e.message,"error")}finally{pin.disabled=false}});const updated=document.createElement("small");updated.className="inbox-time";updated.textContent=inboxRelativeTime(c.lastMessageAt);updated.title=c.lastMessageAt?dateText(c.lastMessageAt):"No recent activity";updated.setAttribute("aria-label",updated.title);const actionGroup=document.createElement("div");actionGroup.className="conversation-icon-actions";actionGroup.appendChild(buildThreeDotMenu([markUnread,archive,mute,pin],"Conversation actions"));contactRow.append(contactAvatar,identity);item.append(contactRow,actionGroup,who,last,updated);item.addEventListener("click",()=>openConversation(c.id,c));item.addEventListener("keydown",ev=>{if(ev.target!==item)return;if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();openConversation(c.id,c)}});host.appendChild(item)})}
async function openConversation(id,data){if(me)updateDoc(doc(db,"conversations",id),{["unreadCounts."+me.uid]:0}).catch(e=>console.warn("Could not clear unread count",e));stopMyTyping();if(stopTypingWatch){stopTypingWatch();stopTypingWatch=null}activeId=id;activeData=data;$("messaging").classList.add("chat-open");$("chatHead").innerHTML='<button class="back-mobile" id="backToInbox" type="button">← Back</button><button id="chatSearchToggle" class="chat-call-button" type="button" title="Search messages" aria-label="Search messages">⌕</button><button id="exportChatButton" class="chat-call-button" type="button" title="Export conversation" aria-label="Export conversation">⇩</button><button id="toggleMessageSelection" class="chat-call-button" type="button" aria-label="Select messages" title="Select messages" aria-pressed="false">☑</button><div class="chat-peer-identity"><button id="chatPeerProfile" class="chat-peer-name" type="button" title="View profile" style="border:0;background:transparent;padding:0;text-align:left;font:inherit;color:inherit;cursor:pointer;text-decoration:none">'+escapeHtml(((data.conversationType==="member")?nameFor(data):(data.businessName||nameFor(data))))+'</button><small id="chatPeerPresence" class="chat-peer-presence" hidden></small></div><button id="chatDetailsToggle" class="chat-call-button" type="button" title="Contact details" aria-label="Contact details">ⓘ</button><button id="chatSafetyToggle" class="chat-call-button" type="button" aria-label="Safety options" title="Block or report this contact">⚑</button><div class="chat-call-actions"><button id="wallpaperButton" class="chat-call-button" type="button" title="Chat wallpaper" aria-label="Chat wallpaper">▧</button><button id="voiceCallButton" class="chat-call-button" type="button" title="Voice call" aria-label="Voice call"><svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1.02-.24c1.12.37 2.33.57 3.58.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.6 21 3 13.4 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.46.57 3.58a1 1 0 0 1-.24 1.02z"/></svg></button><button id="videoCallButton" class="chat-call-button" type="button" title="Video call" aria-label="Video call"><svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M4 6.5A2.5 2.5 0 0 0 1.5 9v6A2.5 2.5 0 0 0 4 17.5h10a2.5 2.5 0 0 0 2.5-2.5v-1.1l4.4 3.1c.66.47 1.6 0 1.6-.81V7.81c0-.81-.94-1.28-1.6-.81l-4.4 3.1V9A2.5 2.5 0 0 0 14 6.5z"/></svg></button></div><div id="wallpaperPanel" class="wallpaper-panel" hidden><h3>Chat wallpaper</h3><div class="wallpaper-options"><button type="button" class="wallpaper-choice wallpaper-soft" data-wallpaper="soft" aria-pressed="false">Soft pastel</button><button type="button" class="wallpaper-choice wallpaper-night" data-wallpaper="night" aria-pressed="false">Dark night</button><button type="button" class="wallpaper-choice wallpaper-nature" data-wallpaper="nature" aria-pressed="false">Nature</button><button type="button" class="wallpaper-choice wallpaper-warm" data-wallpaper="warm" aria-pressed="false">Warm neutral</button></div><input id="wallpaperPhotoInput" type="file" accept="image/*" hidden><div class="wallpaper-panel-actions"><button id="uploadWallpaperButton" type="button">Choose my photo</button><button id="resetWallpaperButton" class="reset-wallpaper" type="button">Reset</button></div><p id="wallpaperStatus" style="font-size:11px;color:#65676B;margin:9px 0 0">Your choice is saved for this conversation.</p></div>';$("toggleMessageSelection").addEventListener("click",()=>{messageSelectionMode=!messageSelectionMode;selectedMessageIds.clear();$("toggleMessageSelection").textContent=messageSelectionMode?"✓":"☑";$("toggleMessageSelection").setAttribute("aria-label",messageSelectionMode?"Finish selecting messages":"Select messages");$("toggleMessageSelection").setAttribute("aria-pressed",String(messageSelectionMode));syncMessageSelectionControls();updateBulkMessageBar();if(messageSelectionMode)notice("Select a message, then open the three-dot menu to Copy, Edit, Reply or Forward.","")});messageSelectionMode=false;selectedMessageIds.clear();ownMessageIds=[];updateBulkMessageBar();$("exportChatButton").addEventListener("click",exportActiveConversation);refreshBlockState();$("chatSafetyToggle").addEventListener("click",async()=>{const choice=prompt("Contact safety\nType BLOCK to block/unblock this contact, or REPORT to report them.");if(!choice)return;if(choice.trim().toUpperCase()==="BLOCK")await toggleContactBlock();else if(choice.trim().toUpperCase()==="REPORT")await reportContact();else notice("Choose BLOCK or REPORT.","error")});setupWallpaperControls();setupChatContactDetails(data);setupChatContactAvatar(data);
const chatTextSize=document.createElement("select");chatTextSize.id="chatTextSize";chatTextSize.setAttribute("aria-label","Message text size");chatTextSize.title="Message text size";chatTextSize.style.cssText="max-width:112px;padding:7px 8px;border:1px solid #D5DCE7;border-radius:9px;background:#fff;color:#1C1E21;font:12px Arial,sans-serif";
[["small","Small"],["normal","Normal"],["large","Large"]].forEach(([value,label])=>{const option=document.createElement("option");option.value=value;option.textContent="Text: "+label;chatTextSize.append(option)});
const chatTextSizeKey="gbd-chat-text-size-"+me.uid+"-"+id;let savedChatTextSize="normal";try{savedChatTextSize=localStorage.getItem(chatTextSizeKey)||"normal"}catch(e){}if(!["small","normal","large"].includes(savedChatTextSize))savedChatTextSize="normal";chatTextSize.value=savedChatTextSize;
function applyChatTextSize(value){const sizes={small:"13px",normal:"15px",large:"18px"};$("chatMessages").style.fontSize=sizes[value]||sizes.normal}
applyChatTextSize(savedChatTextSize);chatTextSize.addEventListener("change",()=>{applyChatTextSize(chatTextSize.value);try{localStorage.setItem(chatTextSizeKey,chatTextSize.value)}catch(e){}});
$("chatHead").append(chatTextSize);
/* WhatsApp-style single chat options menu: keep calls and contact name visible, group chat tools together. */
const chatMenuStyle=document.createElement("style");chatMenuStyle.id="gbd-chat-options-menu-style";chatMenuStyle.textContent=`.gbd-chat-menu-wrap{position:relative;display:inline-flex;align-items:center;margin-left:auto;flex:0 0 auto}.gbd-chat-menu-trigger{width:38px;height:38px;border:0;border-radius:50%;background:transparent;color:#344054;font-size:25px;line-height:1;cursor:pointer}.gbd-chat-menu-trigger:hover{background:#F0F2F5}.gbd-chat-menu-panel{position:absolute;right:0;top:44px;z-index:10020;display:none;min-width:220px;max-width:min(86vw,300px);max-height:min(70vh,520px);overflow:auto;padding:7px;background:#fff;border:1px solid #E4E6EB;border-radius:13px;box-shadow:0 10px 30px #10182825}.gbd-chat-menu-panel.open{display:flex;flex-direction:column;gap:4px}.gbd-chat-menu-panel>button,.gbd-chat-menu-panel>select{width:100%;min-height:40px;padding:9px 11px;border:0;border-radius:8px;background:#fff;color:#1C1E21;text-align:left;font:700 15px/1.35 Arial,sans-serif;cursor:pointer}.gbd-chat-menu-panel>button:hover{background:#F2F4F7}.gbd-chat-menu-panel .wallpaper-panel{position:static!important;order:20}.chat-head .gbd-chat-menu-wrap{order:10}.chat-head .chat-call-actions{order:9}.chat-head #chatPeerProfile{flex:1 1 auto;min-width:70px}.message-action-icon{display:none!important}.bubble{position:relative}.bubble.mine:after{content:"";position:absolute;right:-6px;bottom:5px;width:0;height:0;border-style:solid;border-width:0 0 9px 9px;border-color:transparent transparent transparent #1877F2}.bubble:not(.mine):after{content:"";position:absolute;left:-6px;bottom:5px;width:0;height:0;border-style:solid;border-width:0 9px 9px 0;border-color:transparent #F0F2F5 transparent transparent}.bubble.mine{color:var(--gbd-chat-message-text,#FFFFFF)!important}#messageText{color:var(--gbd-chat-message-text,#1C1E21)!important}.chat-wallpaper-photo{background-size:cover!important;background-position:center center!important;background-repeat:no-repeat!important}`;
document.head.appendChild(chatMenuStyle);
const menuWrap=document.createElement("div");menuWrap.className="gbd-chat-menu-wrap";
const menuTrigger=document.createElement("button");menuTrigger.type="button";menuTrigger.className="gbd-chat-menu-trigger";menuTrigger.textContent="⋮";menuTrigger.title="Chat options";menuTrigger.setAttribute("aria-label","Chat options");menuTrigger.setAttribute("aria-expanded","false");
const menuPanel=document.createElement("div");menuPanel.className="gbd-chat-menu-panel";menuPanel.setAttribute("aria-label","Chat options");
/* Message text colour controls are grouped inside the top three-dot menu. */
const textColorTitle=document.createElement("div");textColorTitle.textContent="Message text colour";textColorTitle.style.cssText="padding:7px 11px 2px;color:#667085;font:800 13px/1.35 Arial,sans-serif;text-transform:uppercase;letter-spacing:.04em";menuPanel.appendChild(textColorTitle);
const textColorRow=document.createElement("div");textColorRow.style.cssText="display:flex;gap:9px;padding:7px 10px 10px;align-items:center";
const textColorChoices=[["#FFFFFF","White"],["#111111","Black"],["#8B5CF6","Purple"],["#F97316","Orange"]];
function applyMessageTextColor(color){document.documentElement.style.setProperty("--gbd-chat-message-text",color);try{localStorage.setItem("gbd-chat-message-text",color)}catch(e){}textColorRow.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.color===color)))}
let savedMessageTextColor="#FFFFFF";try{savedMessageTextColor=localStorage.getItem("gbd-chat-message-text")||"#FFFFFF"}catch(e){}
textColorChoices.forEach(([color,label])=>{const swatch=document.createElement("button");swatch.type="button";swatch.dataset.color=color;swatch.title=label;swatch.setAttribute("aria-label",label+" message text");swatch.style.cssText="width:32px;height:32px;min-height:32px;padding:0;border-radius:50%;border:2px solid #D0D5DD;background:"+color+";box-shadow:inset 0 0 0 1px rgba(0,0,0,.08);cursor:pointer";swatch.addEventListener("click",()=>applyMessageTextColor(color));const colorChoice=document.createElement("span");colorChoice.style.cssText="display:inline-flex;align-items:center;gap:5px;margin-right:7px;font:700 12px Arial,sans-serif;color:#344054";colorChoice.append(swatch,document.createTextNode(label));textColorRow.appendChild(colorChoice)});
menuPanel.appendChild(textColorRow);applyMessageTextColor(savedMessageTextColor);

/* Message actions live in the single top menu. Select one message first. */
const messageActionHeading=document.createElement("div");messageActionHeading.textContent="Selected message";messageActionHeading.style.cssText="padding:7px 11px 3px;color:#667085;font:800 13px/1.35 Arial,sans-serif;text-transform:uppercase;letter-spacing:.04em";
menuPanel.appendChild(messageActionHeading);
[["copy","Copy"],["edit","Edit"],["reply","Reply"],["forward","Forward"],["save","Save"],["delete","Delete"],["translate","Translate"]].forEach(([action,label])=>{const button=document.createElement("button");button.type="button";button.textContent=label;button.dataset.messageAction=action;button.style.cssText="display:flex;align-items:center;width:100%;min-height:40px;padding:9px 11px;border:0;border-radius:8px;background:#fff;color:#1C1E21;text-align:left;font:700 15px/1.35 Arial,sans-serif;cursor:pointer";button.addEventListener("click",()=>{if(selectedMessageIds.size!==1){notice("First choose exactly one message using Select messages in this menu.","error");return}const messageId=[...selectedMessageIds][0];const bubble=[...document.querySelectorAll("#chatMessages .bubble")].find(item=>item.dataset.messageId===messageId);if(!bubble){notice("That message is no longer available.","error");return}const target=bubble.querySelector(".action-"+action);if(!target){notice(action==="edit"?"You can only edit your own text messages.":"That action is not available for this message.","error");return}menuPanel.classList.remove("open");menuTrigger.setAttribute("aria-expanded","false");target.click()});menuPanel.appendChild(button)});
const messageActionDivider=document.createElement("div");messageActionDivider.style.cssText="height:1px;background:#E4E6EB;margin:4px 2px";
menuPanel.appendChild(messageActionDivider);
menuTrigger.addEventListener("click",()=>{const open=menuPanel.classList.toggle("open");menuTrigger.setAttribute("aria-expanded",String(open))});
document.addEventListener("click",event=>{if(!menuWrap.contains(event.target)){menuPanel.classList.remove("open");menuTrigger.setAttribute("aria-expanded","false")}});
menuWrap.append(menuTrigger,menuPanel);
["chatSearchToggle","exportChatButton","toggleMessageSelection","chatDetailsToggle","chatSafetyToggle","wallpaperButton","chatTextSize","chatContactDetails","wallpaperPanel"].forEach(id=>{const item=$(id);if(item){menuPanel.appendChild(item);if(item.tagName==="BUTTON"){item.style.cssText+=";display:flex;align-items:center;gap:9px;text-align:left;width:100%;min-height:40px;padding:9px 11px;border:0;border-radius:8px;background:#fff;color:#1C1E21;font:700 15px/1.35 Arial,sans-serif;cursor:pointer"}else if(item.tagName==="SELECT"){item.style.cssText="width:100%;max-width:none;min-height:40px;padding:9px 11px;border:0;border-radius:8px;background:#fff;color:#1C1E21;font:500 13px Arial,sans-serif"}}});
const menuLabels={chatSearchToggle:"Search messages",exportChatButton:"Export conversation",toggleMessageSelection:"Select messages",chatDetailsToggle:"Contact details",chatSafetyToggle:"Safety and privacy",wallpaperButton:"Chat wallpaper"};
Object.entries(menuLabels).forEach(([id,label])=>{const button=$(id);if(button){button.textContent=label;button.title=label;button.setAttribute("aria-label",label)}});
const textSizeLabel=document.createElement("label");textSizeLabel.htmlFor="chatTextSize";textSizeLabel.textContent="Message text size";textSizeLabel.style.cssText="padding:8px 11px 2px;color:#1C1E21;font:800 14px/1.4 Arial,sans-serif";const textSizeControl=$("chatTextSize");if(textSizeControl)menuPanel.insertBefore(textSizeLabel,textSizeControl);
/* Keep the video call, voice call and three-dot menu together at the right side of the header, in that order. */
const callActions=$("chatHead").querySelector(".chat-call-actions");
if(callActions){
 const videoButton=$("videoCallButton"),voiceButton=$("voiceCallButton");
 if(videoButton)callActions.appendChild(videoButton);
 if(voiceButton)callActions.appendChild(voiceButton);
 // Keep emoji, gallery and voice recording in the message composer, like WhatsApp.
 const composer=$("composer"),field=$("message-compose-field")||composer.querySelector(".message-compose-field"),send=$("sendButton");
 const photo=$("attachPhotoButton"),emoji=$("emojiPickerToggle"),voice=$("recordVoiceButton");
 [photo,emoji,voice].forEach(button=>button?.classList.remove("chat-header-media-button"));
 if(emoji&&field)composer.insertBefore(emoji,field);
 if(photo&&send)composer.insertBefore(photo,send);
 if(voice)composer.appendChild(voice);
 const enterMode=$("enterModeButton");if(enterMode)enterMode.hidden=true;
 callActions.style.cssText+=";display:inline-flex;align-items:center;gap:4px;flex:0 0 auto;order:9;flex-wrap:nowrap";
}
menuWrap.style.order="10";
$("chatHead").appendChild(menuWrap);
const peerProfileButton=$("chatPeerProfile");if(peerProfileButton){peerProfileButton.addEventListener("click",()=>{if(data.conversationType==="member"){const peerId=data.customerId===me.uid?data.ownerId:data.customerId;if(peerId)location.href="public-member.html?id="+encodeURIComponent(peerId)}else if(data.businessId){location.href="business.html?id="+encodeURIComponent(data.businessId)}})}setupPeerPresence(data);watchTyping(id);if(data.conversationType==="member")addOwnerCheck($("chatPeerProfile"),data.customerId===me.uid?data.ownerId:data.customerId);else if(data.businessId)getDoc(doc(db,"businesses",data.businessId)).then(s=>{if(s.exists()&&s.data().verified===true){const b=document.createElement("span");b.className="verified-check";b.textContent="✓";b.setAttribute("role","img");b.setAttribute("aria-label","Verified business");b.style.cssText="display:inline-grid;place-items:center;width:18px;height:18px;margin-left:6px;vertical-align:middle;border-radius:50%;background:#168BFF;color:#fff;font:800 12px/1 Arial,sans-serif";$("chatPeerProfile").appendChild(b)}}).catch(()=>{});$("backToInbox").addEventListener("click",()=>{stopMyTyping();if(stopTypingWatch){stopTypingWatch();stopTypingWatch=null}$("messaging").classList.remove("chat-open")});$("wallpaperPanel").hidden=true;document.getElementById("chatHistorySearch")?.remove();const searchBar=document.createElement("div");searchBar.id="chatHistorySearch";searchBar.style.cssText="display:none;gap:8px;align-items:center;padding:8px 14px;border-bottom:1px solid #e5e7eb;background:#fff";const searchField=document.createElement("input");searchField.type="search";searchField.placeholder="Search messages in this chat";searchField.setAttribute("aria-label","Search messages in this chat");searchField.style.cssText="flex:1;min-width:0;padding:9px 11px;border:1px solid #d8dee8;border-radius:9px;font:14px Arial,sans-serif";const searchCount=document.createElement("small");searchCount.style.cssText="white-space:nowrap;color:#65676b";searchBar.append(searchField,searchCount);$("chatHead").insertAdjacentElement("afterend",searchBar);const translationBar=document.createElement("div");translationBar.id="chatTranslationBar";translationBar.style.cssText="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 14px;border-bottom:1px solid #e5e7eb;background:#fff;font:12px Arial,sans-serif;color:#65676B";const translationLabel=document.createElement("label");translationLabel.textContent="文";translationLabel.title="Translate received messages to";translationLabel.htmlFor="chatTranslationLanguage";const translationLanguage=document.createElement("select");translationLanguage.id="chatTranslationLanguage";translationLanguage.setAttribute("aria-label","Preferred translation language");translationLanguage.style.cssText="padding:6px 9px;border:1px solid #d8dee8;border-radius:8px;background:#fff;color:#1C1E21;font:13px Arial,sans-serif";const translationOptions=[["en","English"],["fr","French"],["es","Spanish"],["pt","Portuguese"],["ar","Arabic"],["de","German"],["zh-CN","Chinese"],["hi","Hindi"],["yo","Yoruba"],["sw","Swahili"],["ha","Hausa"],["ig","Igbo"]];translationOptions.forEach(([code,label])=>{const option=document.createElement("option");option.value=code;option.textContent=label;translationLanguage.appendChild(option)});const savedTranslationLanguage=localStorage.getItem("gbd-translate-language-"+me.uid)||"en";translationLanguage.value=translationOptions.some(([code])=>code===savedTranslationLanguage)?savedTranslationLanguage:"en";translationLanguage.addEventListener("change",()=>localStorage.setItem("gbd-translate-language-"+me.uid,translationLanguage.value));const translationPrivacy=document.createElement("span");translationPrivacy.textContent="Google Translate opens separately; only translate text you are comfortable sharing with Google.";translationPrivacy.hidden=true;translationPrivacy.style.cssText="flex-basis:100%;font-size:10px;color:#7A7F87";translationBar.append(translationLabel,translationLanguage,translationPrivacy);searchBar.insertAdjacentElement("afterend",translationBar);menuPanel.appendChild(translationBar);$("chatSearchToggle").addEventListener("click",()=>{searchBar.style.display=searchBar.style.display==="none"?"flex":"none";if(searchBar.style.display==="flex")searchField.focus();else{searchField.value="";searchField.dispatchEvent(new Event("input"))}});searchField.addEventListener("input",()=>{const term=searchField.value.trim().toLowerCase();let shown=0,total=0;document.querySelectorAll("#chatMessages .bubble").forEach(b=>{total++;const match=!term||(b.dataset.searchText||"").includes(term);b.hidden=!match;if(match)shown++});searchCount.textContent=term?(shown+" of "+total+" found"):""});applyChatWallpaper(data.chatWallpaper||"default");$("messageText").value=restoreChatDraft(id);setDraftSaveStatus($("messageText").value.trim()?"Draft restored from this device":"");updateMessageCharacterCount();updateDraftClearButton();$("messageText").disabled=false;$("sendButton").disabled=false;updateComposerState();setMediaControls(true);renderInbox();if(stopMessages)stopMessages();seenMessageSnapshot=false;let initialChatRender=true;$("chatMessages").innerHTML='<div class="empty">Loading messages…</div>';const q=query(collection(db,"conversations",id,"messages"),orderBy("createdAt","asc"));stopMessages=onSnapshot(q,snap=>{if(seenMessageSnapshot&&!getConversationPrefs(activeId).muted===true&&snap.docChanges().some(ch=>ch.type==="added"&&ch.doc.data().senderId!==me.uid))playDirectoryTone("message",false);seenMessageSnapshot=true;const host=$("chatMessages");const oldScrollHeight=host.scrollHeight,oldScrollTop=host.scrollTop,wasNearBottom=oldScrollHeight-oldScrollTop-host.clientHeight<120;host.replaceChildren();scrollLatestButton.classList.remove("visible");const activeSearch=$("chatHistorySearch")?.querySelector("input")?.value.trim().toLowerCase()||"";ownMessageIds=snap.docs.filter(x=>x.data().senderId===me.uid&&!x.data().deletedForEveryone).map(x=>x.id);selectedMessageIds=new Set([...selectedMessageIds].filter(x=>ownMessageIds.includes(x)));let previousMessageDay="";snap.forEach(d=>{const m=d.data();if(m.callEvent&&m.callAudienceUid&&m.callAudienceUid!==me.uid)return;const messageDate=m.createdAt?.toDate?.();if(messageDate&&!Number.isNaN(messageDate.getTime())){const dayKey=messageDate.toLocaleDateString("en-CA");if(dayKey!==previousMessageDay){const separator=document.createElement("div");separator.className="message-date-separator";const today=new Date();const yesterday=new Date();yesterday.setDate(today.getDate()-1);let label=messageDate.toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric",year:messageDate.getFullYear()===today.getFullYear()?undefined:"numeric"});if(messageDate.toDateString()===today.toDateString())label="Today";else if(messageDate.toDateString()===yesterday.toDateString())label="Yesterday";separator.textContent=label;host.appendChild(separator);previousMessageDay=dayKey}}const bubble=document.createElement("div");bubble.className="bubble"+(m.senderId===me.uid?" mine":"");bubble.dataset.messageId=d.id;bubble.dataset.messageOwner=String(m.senderId===me.uid);bubble.dataset.messageDeleted=String(!!m.deletedForEveryone);bubble.dataset.searchText=[m.deletedForEveryone?"This message was deleted":(m.text||""),m.senderName||"",m.mediaType||""].join(" ").toLowerCase();bubble.hidden=!!activeSearch&&!bubble.dataset.searchText.includes(activeSearch);const body=document.createElement("div");const sender=document.createElement("strong");sender.textContent=(m.forwarded?"Forwarded · ":"")+(m.senderId===me.uid?"You":(m.senderName||"Member"));addOwnerCheck(sender,m.senderId);if(m.replyTo&&typeof m.replyTo==="object"){const quote=document.createElement("div");quote.style.cssText="margin:5px 0 7px;padding:6px 9px;border-left:3px solid #1685E8;background:rgba(22,133,232,.08);border-radius:6px;font-size:11px;color:#667085";const quoteName=document.createElement("strong");quoteName.textContent="↪ "+(m.replyTo.senderName||"Member");const quoteText=document.createElement("div");quoteText.textContent=m.replyTo.text|| (m.replyTo.mediaType==="image"?"📷 Photo":m.replyTo.mediaType==="audio"?"🎙 Voice message":"Message");quote.append(quoteName,quoteText);body.appendChild(quote)}const messageText=document.createElement("div");messageText.className="media-caption";messageText.textContent=m.text||"";/* WhatsApp chat bubbles do not repeat the sender name. */if(m.deletedForEveryone){const deleted=document.createElement("em");deleted.textContent="This message was deleted";deleted.style.cssText="color:#777;font-size:13px";body.appendChild(deleted)}else if(m.mediaType==="image"&&typeof m.mediaUrl==="string"&&m.mediaUrl.startsWith("https://res.cloudinary.com/")){const img=document.createElement("img");img.className="bubble-media-image";img.src=m.mediaUrl;img.alt="Shared picture";img.loading="lazy";img.addEventListener("click",()=>window.open(m.mediaUrl,"_blank","noopener"));body.appendChild(img)}else if(m.mediaType==="audio"&&typeof m.mediaUrl==="string"&&m.mediaUrl.startsWith("https://res.cloudinary.com/")){const player=document.createElement("div");player.className="gbd-voice-player";player.setAttribute("role","group");player.setAttribute("aria-label","Voice message");
const audio=document.createElement("audio");audio.controls=false;audio.preload="metadata";audio.src=m.mediaUrl;audio.setAttribute("aria-label","Voice message audio");audio.style.cssText="display:none!important";
const play=document.createElement("button");play.type="button";play.className="gbd-voice-play";play.textContent="▶";play.setAttribute("aria-label","Play voice message");
const wave=document.createElement("button");wave.type="button";wave.className="gbd-voice-wave";wave.setAttribute("aria-label","Seek in voice message");
const bars=[];for(let i=0;i<36;i++){const bar=document.createElement("span");bar.className="gbd-voice-bar";bar.style.height=(7+((i*13+Math.floor(i/3)*7)%19))+"px";wave.appendChild(bar);bars.push(bar)}
const duration=document.createElement("span");duration.className="gbd-voice-duration";const formatPlayerTime=seconds=>{const n=Math.max(0,Math.floor(Number(seconds)||0));return String(Math.floor(n/60))+":"+String(n%60).padStart(2,"0")};duration.textContent=formatPlayerTime(m.durationSeconds||0);
const updateVoiceProgress=()=>{const total=audio.duration||Number(m.durationSeconds)||0,progress=total?audio.currentTime/total:0;bars.forEach((bar,index)=>bar.classList.toggle("played",index/ bars.length<=progress));duration.textContent=formatPlayerTime(audio.ended?total:(audio.currentTime||0))};
play.addEventListener("click",async()=>{try{if(audio.paused){document.querySelectorAll("#chatMessages audio").forEach(other=>{if(other!==audio){other.pause();const otherPlayer=other.closest(".gbd-voice-player");if(otherPlayer){const otherButton=otherPlayer.querySelector(".gbd-voice-play");if(otherButton){otherButton.textContent="▶";otherButton.setAttribute("aria-label","Play voice message")}}}});await audio.play();play.textContent="Ⅱ";play.setAttribute("aria-label","Pause voice message")}else{audio.pause();play.textContent="▶";play.setAttribute("aria-label","Play voice message")}}catch(error){notice("Voice message could not be played: "+(error.message||"Please try again."),"error")}});
audio.addEventListener("timeupdate",updateVoiceProgress);audio.addEventListener("loadedmetadata",updateVoiceProgress);audio.addEventListener("ended",()=>{play.textContent="▶";play.setAttribute("aria-label","Play voice message");audio.currentTime=0;updateVoiceProgress()});audio.addEventListener("pause",()=>{if(audio.ended||audio.currentTime===0){play.textContent="▶";play.setAttribute("aria-label","Play voice message")}});
wave.addEventListener("click",event=>{const total=audio.duration||Number(m.durationSeconds)||0;if(!total)return;const rect=wave.getBoundingClientRect();audio.currentTime=Math.max(0,Math.min(total,((event.clientX-rect.left)/rect.width)*total));updateVoiceProgress()});
player.append(play,wave,duration);body.append(player,audio);}if(m.callEvent&&m.callStatus==="missed"){bubble.classList.add("call-event");const heading=document.createElement("div");heading.className="call-event-heading";const callIcon=document.createElement("span");callIcon.className="call-event-icon";callIcon.textContent=m.callType==="video"?"▣":"☎";const callLabel=document.createElement("strong");callLabel.textContent=m.callType==="video"?"Video call":"Voice call";heading.append(callIcon,callLabel);body.appendChild(heading);const callDetail=document.createElement("span");callDetail.className="call-event-detail";const incoming=m.callDirection==="callee";callDetail.textContent=incoming?"Missed "+(m.callType==="video"?"video":"voice")+" call":"No answer";body.appendChild(callDetail);if(incoming){const callBack=document.createElement("button");callBack.type="button";callBack.className="call-history-action";callBack.textContent="Tap to call back";callBack.addEventListener("click",()=>startLiveCall(m.callType==="video"?"video":"voice"));body.appendChild(callBack)}}else if(m.text&&!m.deletedForEveryone)body.append(messageText);if(m.edited&&!m.deletedForEveryone){const edited=document.createElement("small");edited.textContent=" · edited";edited.style.cssText="color:#8A8490;font-size:10px";body.appendChild(edited)}const time=document.createElement("small");time.textContent=m.createdAt?(m.createdAt.toDate?m.createdAt.toDate():new Date(m.createdAt)).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}):"";if(messageSelectionMode&&!m.deletedForEveryone){const selectLabel=document.createElement("label");selectLabel.className="message-select-control";const selectBox=document.createElement("input");selectBox.type="checkbox";selectBox.className="message-select-checkbox";selectBox.checked=selectedMessageIds.has(d.id);selectBox.setAttribute("aria-label","Select this message");selectBox.addEventListener("change",()=>{if(selectBox.checked)selectedMessageIds.add(d.id);else selectedMessageIds.delete(d.id);updateBulkMessageBar()});selectLabel.append(selectBox,document.createTextNode("Select"));time.appendChild(selectLabel)}bubble.append(body,time);if(!m.deletedForEveryone){const savedBy=Array.isArray(m.savedBy)?m.savedBy:[];const isSaved=savedBy.includes(me.uid);const saveButton=document.createElement("button");saveButton.type="button";saveButton.textContent=isSaved?"★":"☆";saveButton.className="message-action-icon action-save";saveButton.setAttribute("aria-label",isSaved?"Remove from saved messages":"Save message");saveButton.title=isSaved?"Remove from saved messages":"Save this message";saveButton.setAttribute("aria-pressed",String(isSaved));saveButton.style.cssText="margin-left:8px;border:0;background:transparent;color:"+(isSaved?"#D69E22":"#1685E8")+";font-size:11px;font-weight:700;cursor:pointer";saveButton.addEventListener("click",async()=>{saveButton.disabled=true;try{await updateDoc(doc(db,"conversations",id,"messages",d.id),{savedBy:isSaved?arrayRemove(me.uid):arrayUnion(me.uid)});saveButton.textContent=isSaved?"☆":"★";saveButton.title=isSaved?"Save this message":"Remove from saved messages";saveButton.setAttribute("aria-pressed",String(!isSaved));saveButton.style.color=isSaved?"#1685E8":"#D69E22";notice(isSaved?"Message removed from saved messages.":"Message saved for you.","success")}catch(e){notice("Could not update saved message: "+e.message,"error")}finally{saveButton.disabled=false}});time.appendChild(saveButton)}if(!m.deletedForEveryone&&m.text){const copyButton=document.createElement("button");copyButton.type="button";copyButton.textContent="▢";copyButton.className="message-action-icon action-copy";copyButton.setAttribute("aria-label","Copy message");copyButton.title="Copy message text";copyButton.style.cssText="margin-left:8px;border:0;background:transparent;color:#1685E8;font-size:11px;cursor:pointer";copyButton.addEventListener("click",async()=>{try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(m.text)}else{const temp=document.createElement("textarea");temp.value=m.text;temp.setAttribute("readonly","");temp.style.position="fixed";temp.style.opacity="0";document.body.appendChild(temp);temp.select();const ok=document.execCommand("copy");temp.remove();if(!ok)throw new Error("Copy is not available in this browser.")}copyButton.textContent="Copied";notice("Message copied.","success");setTimeout(()=>{copyButton.textContent="▢"},1400)}catch(e){notice("Could not copy this message: "+e.message,"error")}});time.appendChild(copyButton)}if(!m.deletedForEveryone){const replyButton=document.createElement("button");replyButton.type="button";replyButton.textContent="↩";replyButton.className="message-action-icon action-reply";replyButton.setAttribute("aria-label","Reply to message");replyButton.title="Reply to this message";replyButton.style.cssText="margin-left:8px;border:0;background:transparent;color:#1685E8;font-size:11px;cursor:pointer";replyButton.addEventListener("click",()=>setReplyTarget({id:d.id,senderId:m.senderId,senderName:m.senderName||"Member",text:m.text||"",mediaType:m.mediaType||null}));time.appendChild(replyButton)}/* Per-message quick-reaction emoji row removed: emojis are selected from the single composer picker. */if(!m.deletedForEveryone){const forward=document.createElement("button");forward.type="button";forward.textContent="➦";forward.className="message-action-icon action-forward";forward.setAttribute("aria-label","Forward message");forward.title="Forward this message to another conversation";forward.style.cssText="margin-left:8px;border:0;background:transparent;color:#1685E8;font-size:11px;cursor:pointer";forward.addEventListener("click",async()=>{const targets=conversations.filter(c=>c.id!==activeId);if(!targets.length){notice("Start another conversation before forwarding a message.","error");return}const choices=targets.map((c,i)=>(i+1)+". "+(c.conversationType==="member"?nameFor(c):(c.businessName||nameFor(c))));const answer=prompt("Forward to which conversation? Enter its number:\n"+choices.join("\n"));if(answer===null)return;const index=Number(answer)-1;if(!Number.isInteger(index)||index<0||index>=targets.length){notice("Please enter a valid conversation number.","error");return}const target=targets[index];const mediaUrl=typeof m.mediaUrl==="string"&&m.mediaUrl.startsWith("https://res.cloudinary.com/")?m.mediaUrl:"";const mediaType=["image","audio"].includes(m.mediaType)&&mediaUrl?m.mediaType:null;if(!m.text&&!mediaType){notice("This message cannot be forwarded.","error");return}forward.disabled=true;try{const forwardedText=m.text||"";const forwardedMessage=doc(collection(db,"conversations",target.id,"messages"));const recipient=(target.participants||[]).find(uid=>uid!==me.uid);const forwardBatch=writeBatch(db);forwardBatch.set(forwardedMessage,{senderId:me.uid,senderName:(me.displayName||me.email||"Member").slice(0,100),text:forwardedText,mediaUrl:mediaUrl||"",mediaType,forwarded:true,forwardedFrom:m.senderName||"Member",createdAt:serverTimestamp(),...(mediaType==="audio"&&m.durationSeconds?{durationSeconds:m.durationSeconds}:{})});const conversationUpdate={lastMessage:mediaType==="image"?"📷 Photo":mediaType==="audio"?"🎤 Voice message":forwardedText,lastMessageAt:serverTimestamp()};if(recipient)conversationUpdate["unreadCounts."+recipient]=increment(1);forwardBatch.update(doc(db,"conversations",target.id),conversationUpdate);await forwardBatch.commit();void notifyMessagePush(target.id,forwardedMessage.id);notice("Message forwarded successfully.","success")}catch(e){notice("Message could not be forwarded: "+e.message,"error")}finally{forward.disabled=false}});time.appendChild(forward)}if(m.senderId===me.uid&&!m.deletedForEveryone){if(m.text&&!m.mediaType){const edit=document.createElement("button");edit.type="button";edit.textContent="✎";edit.className="message-action-icon action-edit";edit.setAttribute("aria-label","Edit message");edit.title="Edit this message";edit.style.cssText="margin-left:8px;border:0;background:transparent;color:#1685E8;font-size:11px;cursor:pointer";edit.addEventListener("click",async()=>{const revised=prompt("Edit your message:",m.text||"");if(revised===null)return;const clean=revised.trim();if(!clean){notice("A message cannot be empty.","error");return}if(clean===(m.text||""))return;edit.disabled=true;try{await updateDoc(doc(db,"conversations",id,"messages",d.id),{text:clean,edited:true,editedAt:serverTimestamp()});if(activeId===id)await updateDoc(doc(db,"conversations",id),{lastMessage:clean,lastMessageAt:serverTimestamp()})}catch(e){notice("Message could not be edited: "+e.message,"error")}finally{edit.disabled=false}});time.appendChild(edit)}const del=document.createElement("button");del.type="button";del.textContent="⌫";del.className="message-action-icon action-delete";del.setAttribute("aria-label","Delete message");del.title="Delete this message for everyone";del.style.cssText="margin-left:8px;border:0;background:transparent;color:#667085;font-size:11px;cursor:pointer";del.addEventListener("click",async()=>{if(!confirm("Delete this message for everyone?"))return;del.disabled=true;try{await updateDoc(doc(db,"conversations",id,"messages",d.id),{text:"",mediaUrl:"",mediaType:null,deletedForEveryone:true,deletedBy:me.uid,deletedAt:serverTimestamp()})}catch(e){notice("Message could not be deleted: "+e.message,"error")}finally{del.disabled=false}});time.appendChild(del);const recipient=(activeData?.participants||[]).find(uid=>uid!==me.uid);const delivered=!!recipient&&(m.deliveredTo||[]).includes(recipient);const read=!!recipient&&(m.readBy||[]).includes(recipient);const ticks=document.createElement("span");ticks.textContent=read?"✓✓":delivered?"✓✓":"✓";ticks.title=read?"Read":delivered?"Delivered":"Sent";ticks.setAttribute("aria-label",ticks.title);ticks.style.cssText="display:inline-block;margin-left:5px;font-size:13px;font-weight:800;letter-spacing:-2px;white-space:nowrap;color:"+(read?"#38BDF8":"#9AA0A6");ticks.className="gbd-message-ticks "+(read?"is-read":delivered?"is-delivered":"is-sent");time.appendChild(ticks)}if(m.senderId!==me.uid&&m.text&&!m.deletedForEveryone){const translateButton=document.createElement("button");translateButton.type="button";translateButton.textContent="文";translateButton.className="message-action-icon action-translate";translateButton.setAttribute("aria-label","Translate message");translateButton.title="Open this message in Google Translate";translateButton.style.cssText="margin-left:8px;border:0;background:transparent;color:#1877F2;font-size:11px;font-weight:700;cursor:pointer";translateButton.addEventListener("click",()=>{const targetLanguage=$("chatTranslationLanguage")?.value||"en";const url="https://translate.google.com/?sl=auto&tl="+encodeURIComponent(targetLanguage)+"&text="+encodeURIComponent(m.text)+"&op=translate";const opened=window.open(url,"_blank","noopener,noreferrer");if(!opened)notice("Allow pop-ups for this site to open Google Translate.","error")});time.appendChild(translateButton)}/* Message actions are intentionally not rendered under each bubble. Use the single three-dot menu in the chat header. */host.appendChild(bubble);if(m.senderId!==me.uid){const messageRef=doc(db,"conversations",id,"messages",d.id);updateDoc(messageRef,{deliveredTo:arrayUnion(me.uid)}).then(()=>{if(document.visibilityState==="visible"&&activeId===id)return Promise.all([updateDoc(messageRef,{readBy:arrayUnion(me.uid)}),updateDoc(doc(db,"conversations",id),{["unreadCounts."+me.uid]:0})])}).catch(err=>console.warn("Could not update message receipt",err))}});syncMessageSelectionControls();updateBulkMessageBar();let jumpedToSavedMessage=false;if(pendingSavedMessageId){const target=host.querySelector(`[data-message-id="${CSS.escape(pendingSavedMessageId)}"]`);if(target){target.scrollIntoView({behavior:"smooth",block:"center"});target.style.outline="2px solid #1877F2";target.style.outlineOffset="3px";pendingSavedMessageId=null;jumpedToSavedMessage=true}}if(!jumpedToSavedMessage){if(initialChatRender||wasNearBottom)host.scrollTop=host.scrollHeight;else host.scrollTop=Math.max(0,oldScrollTop+(host.scrollHeight-oldScrollHeight))}initialChatRender=false;if(!snap.size){const p=document.createElement("div");p.className="empty";p.textContent="Start the conversation with a message.";host.appendChild(p)}},e=>notice("Could not load messages: "+e.message,"error"))}

let typingWriteTimer=null;
async function setMyTyping(isTyping,id=activeId){
 if(!me||!id)return;
 try{await updateDoc(doc(db,"conversations",id),{typingUsers:isTyping?arrayUnion(me.uid):arrayRemove(me.uid)})}
 catch(e){console.warn("Typing status could not be updated",e)}
}
function stopMyTyping(){
 if(typingTimer){clearTimeout(typingTimer);typingTimer=null}
 if(typingWriteTimer){clearTimeout(typingWriteTimer);typingWriteTimer=null}
 if(activeId&&me)setMyTyping(false,activeId);
}
function watchTyping(id){
 if(stopTypingWatch)stopTypingWatch();
 const indicator=document.createElement("div");
 indicator.id="typingIndicator";
 indicator.setAttribute("aria-live","polite");
 indicator.style.cssText="min-height:18px;padding:0 18px 4px;font-size:12px;color:#1877F2;font-weight:600";
 $("chatHead").appendChild(indicator);
 stopTypingWatch=onSnapshot(doc(db,"conversations",id),snap=>{
  const users=snap.exists()?(snap.data().typingUsers||[]):[];
  const others=users.filter(uid=>uid!==me.uid);
  indicator.textContent=others.length?"Typing…":"";
 },e=>console.warn("Typing indicator unavailable",e));
}
function applyChatWallpaper(value){
 const host=$("chatMessages");if(!host)return;
 host.classList.remove("chat-wallpaper-soft","chat-wallpaper-night","chat-wallpaper-nature","chat-wallpaper-warm","chat-wallpaper-photo");
 const wallpapers={
  soft:"linear-gradient(135deg,#FCE7F3 0%,#EDE9FE 100%)",
  night:"linear-gradient(135deg,#101827 0%,#263B61 100%)",
  nature:"linear-gradient(135deg,#DDEBD8 0%,#9BC5A5 100%)",
  warm:"linear-gradient(135deg,#FFF1D6 0%,#EED7BD 100%)"
 };
 host.style.backgroundColor="#FCFAF6";
 host.style.backgroundImage="none";
 host.style.backgroundSize="cover";
 host.style.backgroundPosition="center";
 host.style.backgroundRepeat="no-repeat";
 if(Object.prototype.hasOwnProperty.call(wallpapers,value)){
  host.style.backgroundImage=wallpapers[value];
  host.classList.add("chat-wallpaper-"+value);
 }else if(typeof value==="string"&&value.startsWith("https://res.cloudinary.com/")){
  host.style.backgroundImage='url("'+value.replace(/["\\]/g,"")+'")';
  host.style.backgroundSize="cover";
  host.classList.add("chat-wallpaper-photo");
 }
 document.querySelectorAll("[data-wallpaper]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.wallpaper===value)));
}
async function saveChatWallpaper(value){
 if(!activeId||!me)throw new Error("Open a conversation first.");
 await updateDoc(doc(db,"conversations",activeId),{chatWallpaper:value,wallpaperUpdatedAt:serverTimestamp()});
 activeData={...activeData,chatWallpaper:value};applyChatWallpaper(value);
}
function setupWallpaperControls(){
 const panel=$("wallpaperPanel"),photo=$("wallpaperPhotoInput");
 $("wallpaperButton").addEventListener("click",()=>{panel.hidden=!panel.hidden});
 document.querySelectorAll("[data-wallpaper]").forEach(button=>button.addEventListener("click",async()=>{
  button.disabled=true;$("wallpaperStatus").textContent="Saving wallpaper…";
  try{await saveChatWallpaper(button.dataset.wallpaper);$("wallpaperStatus").textContent="Wallpaper saved for this conversation."}
  catch(e){$("wallpaperStatus").textContent="Could not save: "+e.message}
  finally{button.disabled=false}
 }));
 $("uploadWallpaperButton").addEventListener("click",()=>photo.click());
 photo.addEventListener("change",async()=>{
  const file=photo.files?.[0];if(!file)return;
  $("uploadWallpaperButton").disabled=true;$("wallpaperStatus").textContent="Uploading your photo…";
  try{const url=await uploadWallpaperPhoto(file);await saveChatWallpaper(url);$("wallpaperStatus").textContent="Your photo is now this conversation's wallpaper."}
  catch(e){$("wallpaperStatus").textContent="Could not set photo: "+e.message}
  finally{photo.value="";$("uploadWallpaperButton").disabled=false}
 });
 $("resetWallpaperButton").addEventListener("click",async()=>{
  $("resetWallpaperButton").disabled=true;$("wallpaperStatus").textContent="Resetting wallpaper…";
  try{await saveChatWallpaper("default");$("wallpaperStatus").textContent="Default wallpaper restored."}
  catch(e){$("wallpaperStatus").textContent="Could not reset: "+e.message}
  finally{$("resetWallpaperButton").disabled=false}
 });
}
function escapeHtml(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function startForBusiness(id){const snap=await getDoc(doc(db,"businesses",id));if(!snap.exists()||snap.data().status!=="approved")throw new Error("This business is not available for messaging.");const b=snap.data();if(b.ownerId===me.uid)throw new Error("You cannot start a customer conversation with your own business.");if(!b.ownerId)throw new Error("This business does not have an available owner account.");const userSnap=await getDoc(doc(db,"users",me.uid)),customerName=userSnap.data()?.displayName||me.displayName||me.email?.split("@")[0]||"Customer";const ownerSnap=await getDoc(doc(db,"users",b.ownerId)),ownerName=ownerSnap.data()?.displayName||"Business owner";const conversationId=id;const ref=doc(db,"conversations",conversationId+"_"+me.uid);const data={conversationType:"business",businessId:conversationId,businessName:b.businessName||"Business",customerId:me.uid,customerName,ownerId:b.ownerId,ownerName,participants:[me.uid,b.ownerId],lastMessage:"",createdAt:serverTimestamp(),lastMessageAt:serverTimestamp()};const result=await runTransaction(db,async transaction=>{const existing=await transaction.get(ref);if(existing.exists())return existing.data();transaction.set(ref,data);return data});return{id:ref.id,...result}}
async function startForMember(id){if(!id||id===me.uid)throw new Error("You cannot message your own profile.");const targetSnap=await getDoc(doc(db,"publicProfiles",id));if(!targetSnap.exists())throw new Error("This member profile is not available.");const target=targetSnap.data();const meSnap=await getDoc(doc(db,"users",me.uid));const customerName=meSnap.data()?.displayName||me.displayName||"Member";const ownerName=target.displayName||"Member";const participants=[me.uid,id].sort();const ref=doc(db,"conversations","member_"+participants.join("_"));const data={conversationType:"member",businessId:"",businessName:ownerName,customerId:me.uid,customerName,ownerId:id,ownerName,participants,lastMessage:"",createdAt:serverTimestamp(),lastMessageAt:serverTimestamp()};const result=await runTransaction(db,async transaction=>{const existing=await transaction.get(ref);if(existing.exists())return existing.data();transaction.set(ref,data);return data});return{id:ref.id,...result}}
async function persistOutgoingMessage(messageData,previewText){
 if(!activeId||!activeData||!me)throw new Error("Open a conversation first.");
 const messageRef=doc(collection(db,"conversations",activeId,"messages"));
 const recipient=(activeData.participants||[]).find(uid=>uid!==me.uid);
 const conversationUpdate={lastMessage:previewText,lastMessageAt:serverTimestamp()};
 if(recipient)conversationUpdate["unreadCounts."+recipient]=increment(1);
 const batch=writeBatch(db);
 batch.set(messageRef,{
  ...messageData,
  senderId:me.uid,
  senderName:(me.displayName||me.email||"Member").slice(0,100),
  createdAt:serverTimestamp()
 });
 batch.update(doc(db,"conversations",activeId),conversationUpdate);
 await batch.commit();
 return messageRef;
}
const params=new URLSearchParams(location.search),idFromParam=params.get("businessId"),memberIdFromParam=params.get("userId");
let replyTarget=null;const replyBanner=document.createElement("div");replyBanner.style.cssText="display:none;align-items:center;gap:10px;padding:9px 12px;margin:0 0 8px;background:#eef5ff;border-left:3px solid #1685E8;border-radius:9px;color:#26364a;font-size:12px";const replyDetails=document.createElement("div");replyDetails.style.cssText="min-width:0;flex:1";const replyTitle=document.createElement("strong");replyTitle.textContent="Replying to";const replyExcerpt=document.createElement("div");replyExcerpt.style.cssText="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#667085";replyDetails.append(replyTitle,replyExcerpt);const cancelReply=document.createElement("button");cancelReply.type="button";cancelReply.textContent="✕";cancelReply.setAttribute("aria-label","Cancel reply");cancelReply.style.cssText="border:0;background:transparent;color:#667085;font-size:18px;cursor:pointer";cancelReply.addEventListener("click",()=>clearReply());replyBanner.append(replyDetails,cancelReply);$("composer").prepend(replyBanner);function clearReply(){replyTarget=null;replyBanner.style.display="none";replyExcerpt.textContent=""}function setReplyTarget(target){replyTarget=target;replyTitle.textContent="Replying to "+(target.senderId===me.uid?"yourself":(target.senderName||"Member"));replyExcerpt.textContent=target.text|| (target.mediaType==="image"?"📷 Photo":target.mediaType==="audio"?"🎙 Voice message":"Message");replyBanner.style.display="flex";messageTextField.focus()}const messageTextField=$("messageText"),messageCharacterCount=$("messageCharacterCount");
const scrollLatestButton=$("scrollLatestButton"),chatHistoryPane=$("chatMessages");
function updateScrollLatestButton(){const remaining=chatHistoryPane.scrollHeight-chatHistoryPane.scrollTop-chatHistoryPane.clientHeight;scrollLatestButton.classList.toggle("visible",remaining>140)}
chatHistoryPane.addEventListener("scroll",updateScrollLatestButton,{passive:true});
scrollLatestButton.addEventListener("click",()=>{chatHistoryPane.scrollTo({top:chatHistoryPane.scrollHeight,behavior:"smooth"});scrollLatestButton.classList.remove("visible")});

function chatDraftKey(id=activeId){return "gbd-chat-draft-"+(me?.uid||"guest")+"-"+(id||"none")}
function setDraftSaveStatus(value){const status=$("draftSaveStatus");if(status)status.textContent=value}function saveActiveChatDraft(){if(!activeId||!me)return;try{const value=messageTextField.value.slice(0,2000);if(value.trim()){localStorage.setItem(chatDraftKey(),value);setDraftSaveStatus("Draft saved on this device")}else{localStorage.removeItem(chatDraftKey());setDraftSaveStatus("")}}catch(e){setDraftSaveStatus("Draft could not be saved on this device");console.warn("Could not save message draft",e)}}
function restoreChatDraft(id){try{return localStorage.getItem(chatDraftKey(id))||""}catch(e){return ""}}
function clearActiveChatDraft(){if(!activeId||!me)return;try{localStorage.removeItem(chatDraftKey());setDraftSaveStatus("")}catch(e){}}
const clearDraftButton=document.createElement("button");clearDraftButton.type="button";clearDraftButton.textContent="Clear draft";clearDraftButton.setAttribute("aria-label","Clear saved message draft");clearDraftButton.style.cssText="display:none;margin:3px 0 0 auto;padding:4px 8px;border:0;border-radius:7px;background:#F0F2F5;color:#65676B;font:12px Arial,sans-serif;cursor:pointer";messageCharacterCount.insertAdjacentElement("afterend",clearDraftButton);function updateDraftClearButton(){clearDraftButton.style.display=messageTextField.value.trim()?"block":"none"}clearDraftButton.addEventListener("click",()=>{if(!messageTextField.value.trim())return;if(!confirm("Clear this unsent message draft?"))return;messageTextField.value="";clearActiveChatDraft();updateMessageCharacterCount();updateDraftClearButton();renderInbox();messageTextField.focus();notice("Draft cleared.","success")});
messageTextField.addEventListener("input",()=>{saveActiveChatDraft();renderInbox();updateDraftClearButton()});function updateMessageCharacterCount(){const count=messageTextField.value.length;messageCharacterCount.textContent=count.toLocaleString()+" / 2,000";messageCharacterCount.style.color=count>=1900?"#B42318":"var(--muted)";updateDraftClearButton()}messageTextField.addEventListener("input",updateMessageCharacterCount);
const emojiToggle=$("emojiPickerToggle");
const emojiPanel=document.createElement("section");
emojiPanel.className="gbd-emoji-panel";
emojiPanel.setAttribute("role","dialog");
emojiPanel.setAttribute("aria-label","Emoji picker");
const emojiGrid=document.createElement("div");
emojiGrid.className="gbd-emoji-panel-grid";
const chatEmojis=["😀","😃","😄","😁","😆","😅","😂","🤣","😊","🙂","😉","😍","🥰","😘","😎","🤗","🤔","😢","😭","😡","🙏","👏","👍","👎","❤️","🧡","💛","💚","💙","💜","🖤","🤍","💕","💞","💯","🔥","✨","🎉","🌹","🌸","☀️","🌍","⭐","✅","🙌","🤝","💪","👋","🤩","🥳","😇","😴","🤦","🤷","💐","🎂","🍀","💡","💬","📷","🎵"];
chatEmojis.forEach(emoji=>{const b=document.createElement("button");b.type="button";b.textContent=emoji;b.setAttribute("aria-label",emoji);b.addEventListener("click",()=>{const start=messageTextField.selectionStart??messageTextField.value.length,end=messageTextField.selectionEnd??start;const value=messageTextField.value;messageTextField.value=value.slice(0,start)+emoji+value.slice(end);const caret=start+emoji.length;messageTextField.focus();messageTextField.setSelectionRange(caret,caret);messageTextField.dispatchEvent(new Event("input",{bubbles:true}));});emojiGrid.append(b)});
emojiPanel.append(emojiGrid);
$("composer").before(emojiPanel);
function closeEmojiPicker(){emojiPanel.classList.remove("open");emojiToggle.setAttribute("aria-expanded","false")}
emojiToggle.addEventListener("click",()=>{const opening=!emojiPanel.classList.contains("open");emojiPanel.classList.toggle("open",opening);emojiToggle.setAttribute("aria-expanded",String(opening));});
document.addEventListener("keydown",event=>{if(event.key==="Escape")closeEmojiPicker()});
document.addEventListener("pointerdown",event=>{if(emojiPanel.classList.contains("open")&&!emojiPanel.contains(event.target)&&event.target!==emojiToggle)closeEmojiPicker()});

updateMessageCharacterCount();
$("conversationSearch").addEventListener("input",renderInbox);
$("inboxFilterTabs").querySelectorAll("[data-inbox-filter]").forEach(button=>{button.style.cssText="border:1px solid #D8E1EC;border-radius:18px;background:#fff;color:#475467;padding:6px 11px;font-size:12px;font-weight:700;cursor:pointer";button.addEventListener("click",()=>{activeInboxFilter=button.dataset.inboxFilter;updateInboxFilterTabs();renderInbox()})});updateInboxFilterTabs();async function markAllInboxRead(){if(!me)return;const unread=conversations.filter(c=>getConversationPrefs(c.id).archived!==true&&Number(c.unreadCounts?.[me.uid]||0)>0);if(!unread.length){notice("All inbox conversations are already read.","success");return}const b=$("markAllReadButton");if(b){b.disabled=true;b.textContent="Marking…"}try{await Promise.all(unread.map(c=>updateDoc(doc(db,"conversations",c.id),{["unreadCounts."+me.uid]:0})));conversations=conversations.map(c=>unread.some(u=>u.id===c.id)?{...c,unreadCounts:{...(c.unreadCounts||{}),[me.uid]:0}}:c);renderInbox();notice(unread.length+" conversation"+(unread.length===1?"":"s")+" marked as read.","success")}catch(e){notice("Could not mark all conversations as read. "+(e?.message||""),"error")}finally{const button=$("markAllReadButton");if(button){button.disabled=false;button.textContent="Mark all read"}}}
function updateInboxSortControl(){const b=$("inboxSortToggle");if(!b)return;const unreadFirst=inboxSortMode==="unread";b.textContent=unreadFirst?"Sort: Unread first":"Sort: Recent";b.setAttribute("aria-pressed",String(unreadFirst));b.setAttribute("aria-label",unreadFirst?"Sorting unread conversations first. Activate to sort by recent activity.":"Sorting by recent activity. Activate to sort unread conversations first.");b.title=b.getAttribute("aria-label")}$("markAllReadButton")?.addEventListener("click",markAllInboxRead);updateInboxSortControl();$("inboxSortToggle").addEventListener("click",()=>{inboxSortMode=inboxSortMode==="recent"?"unread":"recent";updateInboxSortControl();renderInbox()});

let messageSending=false;
function updateComposerState(){
 const field=$("messageText"),button=$("sendButton");if(!field||!button)return;
 button.disabled=!activeId||messageSending||!field.value.trim();
 field.style.height="auto";field.style.height=Math.min(field.scrollHeight,120)+"px";
}
const enterModeKey="gbd-enter-mode-"+(me?.uid||"guest");let enterMode="send";
try{enterMode=localStorage.getItem(enterModeKey)==="newline"?"newline":"send"}catch(e){}
function updateEnterModeButton(){const b=$("enterModeButton");b.textContent=enterMode==="send"?"Enter: Send":"Enter: New line";b.title=enterMode==="send"?"Enter sends; Shift+Enter adds a new line":"Enter adds a new line; Ctrl+Enter sends";b.setAttribute("aria-label",b.title)}
updateEnterModeButton();
$("enterModeButton").addEventListener("click",()=>{enterMode=enterMode==="send"?"newline":"send";try{localStorage.setItem(enterModeKey,enterMode)}catch(e){}updateEnterModeButton();notice(enterMode==="send"?"Enter will send messages.":"Enter will add a new line.","success")});
messageTextField.addEventListener("keydown",event=>{
 if(event.key==="Enter"&&!event.isComposing){
  const shouldSend=enterMode==="send"?!event.shiftKey:(event.ctrlKey||event.metaKey);
  if(shouldSend){event.preventDefault();if(!$("sendButton").disabled)$("composer").requestSubmit()}
 }
});
messageTextField.addEventListener("input",updateComposerState);
messageTextField.addEventListener("input",()=>{if(!activeId)return;setMyTyping(true);if(typingTimer)clearTimeout(typingTimer);typingTimer=setTimeout(()=>{typingTimer=null;setMyTyping(false)},1600)});$("composer").addEventListener("submit",async e=>{e.preventDefault();if(messageSending)return;const text=$("messageText").value.trim();if(!text||!activeId||!activeData)return;stopMyTyping();messageSending=true;const btn=$("sendButton");btn.disabled=true;btn.textContent="Sending…";try{const sentMessage=await persistOutgoingMessage({text,...(replyTarget?{replyTo:{...replyTarget}}:{})},text);void notifyMessagePush(activeId,sentMessage.id);$("messageText").value="";clearActiveChatDraft();renderInbox();clearReply();updateMessageCharacterCount();updateComposerState()}catch(err){notice("Message could not be sent: "+err.message,"error")}finally{messageSending=false;btn.textContent="➤";updateComposerState()}});

const photoInput=$("messagePhotoInput"),photoButton=$("attachPhotoButton"),voiceButton=$("recordVoiceButton");
function setMediaControls(enabled){photoButton.disabled=!enabled;voiceButton.disabled=!enabled}
async function uploadCloudinaryFile(file,folder){
 const body=new FormData();body.append("file",file);body.append("upload_preset","gbd_business_photos");body.append("folder",folder);
 const response=await fetch("https://api.cloudinary.com/v1_1/xx3luuyj/auto/upload",{method:"POST",body});
 const data=await response.json();if(!response.ok||!data.secure_url)throw new Error(data.error?.message||"Photo upload failed. Please try a JPG or PNG image.");
 return data.secure_url;
}
async function uploadWallpaperPhoto(file){
 if(!file||!file.type.startsWith("image/"))throw new Error("Please choose an image from your gallery.");
 if(file.size>15*1024*1024)throw new Error("Choose a photo smaller than 15 MB.");
 let uploadFile=file;
 if(file.size>5*1024*1024||!["image/jpeg","image/png","image/webp"].includes(file.type)){
  try{
   const bitmap=await createImageBitmap(file);
   const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
   const canvas=document.createElement("canvas");canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
   const context=canvas.getContext("2d");if(!context)throw new Error("Photo could not be prepared.");
   context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.84));
   if(!blob)throw new Error("Photo could not be prepared. Please choose a JPG or PNG.");
   uploadFile=new File([blob],"chat-wallpaper.jpg",{type:"image/jpeg"});
  }catch(error){
   if(!["image/heic","image/heif","image/avif"].includes(file.type))throw error;
  }
 }
 return await uploadCloudinaryFile(uploadFile,"global-business-directory/chat-wallpapers");
}
async function uploadCloudinaryAudio(file){
 const body=new FormData();
 body.append("file",file);
 body.append("upload_preset","gbd_business_photos");
 body.append("folder","global-business-directory/messages");
 const response=await fetch("https://api.cloudinary.com/v1_1/xx3luuyj/video/upload",{method:"POST",body});
 let data={};
 try{data=await response.json()}catch(_){}
 if(!response.ok||!data.secure_url)throw new Error(data.error?.message||"Voice upload failed. Please try recording again. If it keeps failing, the Cloudinary upload preset may need audio/video permission.");
 return data.secure_url;
}
async function uploadChatMedia(file,kind){
 const max=kind==="audio"?8*1024*1024:5*1024*1024;
 if(kind==="image"&&(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>max))throw new Error("Choose a JPG, PNG or WebP picture no larger than 5 MB.");
 if(kind==="audio"&&(!file.type.startsWith("audio/")||file.size>max))throw new Error("Voice message must be an audio recording smaller than 8 MB.");
 if(kind==="audio")return await uploadCloudinaryAudio(file);
 return await uploadCloudinaryFile(file,"global-business-directory/messages");
}
async function sendMediaMessage(file,kind,durationSeconds=0){
 if(!activeId||!activeData||!me)throw new Error("Open a conversation first.");
 const url=await uploadChatMedia(file,kind);
 const caption=$("messageText").value.trim(); const preview=kind==="image"?"📷 Photo":"🎙 Voice message";
 const sentMessage=await persistOutgoingMessage({text:caption,mediaType:kind,mediaUrl:url,...(kind==="audio"?{durationSeconds}:{}),...(replyTarget?{replyTo:{...replyTarget}}:{})},preview);
 void notifyMessagePush(activeId,sentMessage.id);
 $("messageText").value="";clearActiveChatDraft();updateMessageCharacterCount();
}
photoButton.addEventListener("click",()=>photoInput.click());
let pendingPhotoFile=null,pendingPhotoUrl=null,photoPreviewPanel=null;
function clearPhotoPreview(){
 if(pendingPhotoUrl){URL.revokeObjectURL(pendingPhotoUrl);pendingPhotoUrl=null}
 pendingPhotoFile=null;photoPreviewPanel?.remove();photoPreviewPanel=null;photoInput.value="";
}
function showPhotoPreview(file){
 clearPhotoPreview();
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5*1024*1024){
  notice("Choose a JPG, PNG or WebP picture no larger than 5 MB.","error");return;
 }
 pendingPhotoFile=file;pendingPhotoUrl=URL.createObjectURL(file);
 const panel=document.createElement("section");photoPreviewPanel=panel;panel.className="gbd-photo-preview";panel.setAttribute("aria-label","Picture preview before sending");
 const image=document.createElement("img");image.src=pendingPhotoUrl;image.alt="Preview of picture to send";
 const details=document.createElement("div");details.className="gbd-photo-preview-details";
 const filename=document.createElement("strong");filename.textContent=file.name||"Selected picture";
 const size=document.createElement("small");size.textContent=(file.size/1024/1024).toFixed(2)+" MB · Preview before sending";
 details.append(filename,size);
 const actions=document.createElement("div");actions.className="gbd-photo-preview-actions";
 const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Cancel";cancel.className="gbd-photo-cancel";
 const send=document.createElement("button");send.type="button";send.textContent="Send picture";send.className="gbd-photo-send";
 cancel.addEventListener("click",clearPhotoPreview);
 send.addEventListener("click",async()=>{
  if(!pendingPhotoFile||!activeId)return;
  const selected=pendingPhotoFile;send.disabled=true;cancel.disabled=true;send.textContent="Uploading…";photoButton.disabled=true;
  try{await sendMediaMessage(selected,"image");clearPhotoPreview();notice("Picture sent.","success")}
  catch(e){notice("Could not send picture: "+e.message,"error");send.disabled=false;cancel.disabled=false;send.textContent="Try again"}
  finally{photoButton.disabled=!activeId}
 });
 actions.append(cancel,send);panel.append(image,details,actions);
 $("composer").before(panel);
}
photoInput.addEventListener("change",()=>{const file=photoInput.files?.[0];if(file)showPhotoPreview(file)});

let mediaRecorder=null,recordedChunks=[],recordingStarted=0,recordingStream=null,recordingClock=null,pendingVoiceFile=null,pendingVoiceUrl=null,pendingVoiceDuration=0,voicePreviewPanel=null;
function stopVoiceTracks(){if(recordingStream){recordingStream.getTracks().forEach(track=>track.stop());recordingStream=null}}
function formatVoiceTime(seconds){const n=Math.max(0,Math.floor(seconds));return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")}
function clearVoicePreview(){
 if(pendingVoiceUrl){URL.revokeObjectURL(pendingVoiceUrl);pendingVoiceUrl=null}
 pendingVoiceFile=null;pendingVoiceDuration=0;voicePreviewPanel?.remove();voicePreviewPanel=null;
}
function showVoicePreview(file,duration){
 clearVoicePreview();pendingVoiceFile=file;pendingVoiceDuration=duration;pendingVoiceUrl=URL.createObjectURL(file);
 const panel=document.createElement("section");voicePreviewPanel=panel;panel.className="gbd-voice-preview";panel.setAttribute("aria-label","Voice message playback preview");
 const heading=document.createElement("strong");heading.textContent="Listen before sending";
 const time=document.createElement("small");time.textContent="Recording · "+formatVoiceTime(duration);
 const audio=document.createElement("audio");audio.controls=true;audio.preload="metadata";audio.src=pendingVoiceUrl;
 const actions=document.createElement("div");actions.className="gbd-voice-preview-actions";
 const discard=document.createElement("button");discard.type="button";discard.textContent="Discard";discard.className="gbd-voice-discard";
 const send=document.createElement("button");send.type="button";send.textContent="Send voice message";send.className="gbd-voice-send";
 discard.addEventListener("click",clearVoicePreview);
 send.addEventListener("click",async()=>{
  if(!pendingVoiceFile||!activeId)return;
  const selected=pendingVoiceFile,duration=pendingVoiceDuration;send.disabled=true;discard.disabled=true;send.textContent="Uploading…";voiceButton.disabled=true;
  try{await sendMediaMessage(selected,"audio",duration);clearVoicePreview();notice("Voice message sent.","success")}
  catch(e){notice("Could not send voice message: "+e.message,"error");send.disabled=false;discard.disabled=false;send.textContent="Try again"}
  finally{voiceButton.disabled=!activeId}
 });
 actions.append(discard,send);panel.append(heading,time,audio,actions);$("composer").before(panel);
}
voiceButton.addEventListener("click",async()=>{
 if(mediaRecorder&&mediaRecorder.state==="recording"){mediaRecorder.stop();voiceButton.disabled=true;voiceButton.textContent="Processing…";if(recordingClock){clearInterval(recordingClock);recordingClock=null}return}
 if(pendingVoiceFile){notice("Send or discard your voice preview before recording another.");return}
 if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined"){notice("Voice recording is not supported by this browser. Try an updated Chrome browser.","error");return}
 try{
  recordingStream=await navigator.mediaDevices.getUserMedia({audio:true});recordedChunks=[];
  const preferred=["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(type=>MediaRecorder.isTypeSupported(type));
  mediaRecorder=new MediaRecorder(recordingStream,preferred?{mimeType:preferred}:undefined);recordingStarted=Date.now();
  mediaRecorder.ondataavailable=e=>{if(e.data&&e.data.size)recordedChunks.push(e.data)};
  mediaRecorder.onerror=()=>{stopVoiceTracks();if(recordingClock){clearInterval(recordingClock);recordingClock=null}voiceButton.disabled=false;voiceButton.textContent="🎙";voiceButton.classList.remove("recording");notice("Recording failed. Please try again.","error")};
  mediaRecorder.onstop=()=>{
   const durationSeconds=Math.max(1,(Date.now()-recordingStarted)/1000),blob=new Blob(recordedChunks,{type:mediaRecorder.mimeType||"audio/webm"});stopVoiceTracks();voiceButton.classList.remove("recording");voiceButton.disabled=false;voiceButton.textContent="🎙";
   if(!blob.size){notice("No audio was recorded. Please try again.","error");return}
   if(blob.size>8*1024*1024){notice("This recording is larger than 8 MB. Please record a shorter message.","error");return}
   const extension=blob.type.includes("mp4")?"m4a":"webm";const file=new File([blob],"voice-message."+extension,{type:blob.type});
   showVoicePreview(file,durationSeconds);notice("Listen to your recording before sending.");
  };
  mediaRecorder.start(1000);voiceButton.classList.add("recording");voiceButton.textContent="■ 00:00";
  recordingClock=setInterval(()=>{if(mediaRecorder?.state==="recording")voiceButton.textContent="■ "+formatVoiceTime((Date.now()-recordingStarted)/1000)},250);
  notice("Recording… tap the stop button when you're finished.");
 }catch(e){stopVoiceTracks();voiceButton.disabled=false;voiceButton.textContent="🎙";notice("Microphone access was not available: "+e.message,"error")}
});

$("openSavedMessages").addEventListener("click",showSavedMessages);$("closeSavedMessages").addEventListener("click",()=>$("savedMessagesOverlay").classList.remove("open"));$("savedMessagesOverlay").addEventListener("click",e=>{if(e.target===$("savedMessagesOverlay"))$("savedMessagesOverlay").classList.remove("open")});
onAuthStateChanged(auth,async user=>{if(!user){location.replace("account.html");return}document.body.dataset.authenticated="true";me=user;$("messaging").hidden=false;if("Notification" in window&&Notification.permission==="granted"){enableCallPushNotifications().catch(error=>{console.warn("Automatic push registration could not finish:",error);const status=$("messageNotificationStatus");if(status)status.textContent="Notifications are allowed, but this device still needs to finish setup. Tap the bell to retry."})}if(stopMyPresence){stopMyPresence();stopMyPresence=null}stopMyPresence=startPresence(db,me.uid);watchPresence(online=>{onlineMembers=online;document.querySelectorAll("[data-online-uid]").forEach(el=>applyOnlineDot(el,!!el.dataset.onlineUid&&online.has(el.dataset.onlineUid)));document.querySelectorAll("[data-online-status-uid]").forEach(el=>{el.hidden=!online.has(el.dataset.onlineStatusUid)});updateChatPeerPresence()});watchIncomingCalls();if(stopInbox)stopInbox();if(stopPrefs)stopPrefs();conversationPrefs={};stopPrefs=onSnapshot(collection(db,"users",me.uid,"conversationPrefs"),snap=>{const next={};snap.forEach(d=>next[d.id]=d.data()||{});conversationPrefs=next;renderInbox()},e=>console.warn("Private conversation preferences unavailable",e));const inboxQuery=query(collection(db,"conversations"),where("participants","array-contains",me.uid));stopInbox=onSnapshot(inboxQuery,snap=>{const incoming=snap.docs.map(d=>({id:d.id,...d.data()}));if(inboxSnapshotReady){incoming.forEach(c=>notifyForIncomingConversation(c))}conversations=incoming;previousUnreadCounts=new Map(conversations.map(c=>[c.id,Number(c.unreadCounts?.[me.uid]||0)]));inboxSnapshotReady=true;renderInbox();if(!activeId&&idFromParam){const found=conversations.find(c=>c.businessId===idFromParam);if(found)openConversation(found.id,found)}if(!activeId&&memberIdFromParam){const found=conversations.find(c=>c.conversationType==="member"&&c.participants?.includes(memberIdFromParam));if(found)openConversation(found.id,found)}},e=>notice("Messages are not ready yet. Firestore messaging permissions may need to be added. "+e.message,"error"));try{await loadDirectorySoundPrefs()}catch(e){console.warn("Notification sound preferences unavailable; inbox will continue.",e)}try{await loadFollowedPeople()}catch(e){console.warn("Followed-member shortcuts unavailable; inbox will continue.",e)}try{if(idFromParam){const c=await startForBusiness(idFromParam);await openConversation(c.id,c)}else if(memberIdFromParam){const c=await startForMember(memberIdFromParam);await openConversation(c.id,c)}else notice("Your private inbox is ready.","success")}catch(e){notice("Could not open this conversation: "+e.message,"error")}});
