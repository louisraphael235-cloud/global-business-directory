const {onCall,HttpsError}=require("firebase-functions/v2/https");
const {initializeApp}=require("firebase-admin/app");
const {getAuth}=require("firebase-admin/auth");
const {getFirestore,FieldValue}=require("firebase-admin/firestore");

initializeApp();

const ADMIN_UID="XWHEYBX7B0TMLIAC2UPhghngLZH3";

exports.setMemberAccess=onCall({region:"europe-west1",maxInstances:5},async(request)=>{
  if(!request.auth){
    throw new HttpsError("unauthenticated","Administrator sign-in is required.");
  }
  if(request.auth.uid!==ADMIN_UID){
    throw new HttpsError("permission-denied","Only the designated administrator can change account access.");
  }

  const targetUid=typeof request.data?.targetUid==="string"?request.data.targetUid.trim():"";
  const action=request.data?.action;
  if(!targetUid||targetUid.length>128||!["disable","enable"].includes(action)){
    throw new HttpsError("invalid-argument","A valid member account and action are required.");
  }
  if(targetUid===ADMIN_UID){
    throw new HttpsError("failed-precondition","The administrator account cannot be disabled through this function.");
  }

  const auth=getAuth();
  const db=getFirestore();
  const shouldDisable=action==="disable";

  let previousDisabled;
  try{
    const existingUser=await auth.getUser(targetUid);
    previousDisabled=existingUser.disabled===true;
    await auth.updateUser(targetUid,{disabled:shouldDisable});
  }catch(error){
    if(error.code==="auth/user-not-found"){
      throw new HttpsError("not-found","The member's sign-in account could not be found.");
    }
    console.error("Could not update Firebase Authentication account.",error);
    throw new HttpsError("internal","The member's sign-in status could not be changed.");
  }

  try{
    await db.collection("accountControls").doc(targetUid).set({
      uid:targetUid,
      status:shouldDisable?"disabled":"active",
      reason:shouldDisable?"Disabled by administrator":"",
      disabledAt:shouldDisable?FieldValue.serverTimestamp():null,
      disabledBy:request.auth.uid,
      updatedAt:FieldValue.serverTimestamp(),
      accessManagedBy:"secure-admin-function"
    },{merge:true});
  }catch(error){
    // Restore the exact prior Auth state if the matching control record cannot be saved.
    try{
      await auth.updateUser(targetUid,{disabled:previousDisabled});
    }catch(rollbackError){
      console.error("CRITICAL: Auth rollback failed after account-control write failure.",rollbackError);
    }
    console.error("Could not save account-control status.",error);
    throw new HttpsError("internal","The account status could not be saved. Please refresh and check the account before trying again.");
  }

  if(shouldDisable){
    try{
      await auth.revokeRefreshTokens(targetUid);
    }catch(error){
      // The Auth account is already disabled and the Firestore control is saved.
      // Record this for operator follow-up rather than reporting a false rollback.
      console.error("Account disabled, but refresh-token revocation failed.",error);
    }
  }

  return {success:true,targetUid,status:shouldDisable?"disabled":"active"};
});
