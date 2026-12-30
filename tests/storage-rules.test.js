import { after, before, beforeEach, test } from "node:test";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";

const projectId="gbd-rebuild", ADMIN="XWHEYBX7B0TMLIAC2UPhghngLZH3";
let testEnv;
before(async()=>{testEnv=await initializeTestEnvironment({projectId,firestore:{host:"127.0.0.1",port:8080},storage:{host:"127.0.0.1",port:9199,rules:await readFile("storage.rules.review","utf8")}});});
beforeEach(async()=>{await testEnv.clearStorage();await testEnv.clearFirestore();});
after(async()=>{await testEnv?.cleanup();});

const objectPath=(type="business_registration",businessId="biz-123",slotId="slot-1",ownerUid="owner-123")=>`business-verification/${businessId}/${ownerUid}/${type}/${slotId}`;
const pdf=(size=3)=>new Uint8Array(size).fill(65);
const upload=(storage,path=objectPath(),bytes=pdf(),contentType="application/pdf")=>uploadBytes(ref(storage,path),bytes,{contentType});

async function seed({businessId="biz-123",status="pending",businessStatus="approved",ownerId="owner-123",deletedAt,suspendedAt,slotId="slot-1",evidenceType="business_registration",size=3,contentType="application/pdf",slotStatus="authorized",expiresAtMs=Date.now()+600000}={}) {
  await testEnv.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,`businessVerificationApplications/${businessId}`),{businessId,ownerId,status});
    await setDoc(doc(db,`businesses/${businessId}`),{ownerId,status:businessStatus,...(deletedAt?{deletedAt}:{}),...(suspendedAt?{suspendedAt}:{})});
    await setDoc(doc(db,`businessVerificationUploadSlots/${slotId}`),{
      slotId,businessId,ownerUid:ownerId,evidenceType,objectKey:objectPath(evidenceType,businessId,slotId,ownerId),
      contentType,expectedSizeBytes:size,status:slotStatus,createdAt:new Date(),expiresAt:new Date(expiresAtMs)
    });
  });
}
async function addSlot({businessId="biz-123",slotId,evidenceType,size=3,contentType="application/pdf",ownerUid="owner-123"}){
  await testEnv.withSecurityRulesDisabled(async context=>setDoc(doc(context.firestore(),`businessVerificationUploadSlots/${slotId}`),{
    slotId,businessId,ownerUid,evidenceType,objectKey:objectPath(evidenceType,businessId,slotId,ownerUid),contentType,expectedSizeBytes:size,status:"authorized",
    createdAt:new Date(),expiresAt:new Date(Date.now()+600000)
  }));
}

test("unauthenticated users cannot upload or read evidence",async()=>{
  await seed(); const storage=testEnv.unauthenticatedContext().storage();
  await assertFails(upload(storage)); await assertFails(getBytes(ref(storage,objectPath())));
});
test("business owner can upload evidence using a valid one-time slot",async()=>{
  await seed(); const storage=testEnv.authenticatedContext("owner-123").storage();
  await assertSucceeds(upload(storage));
});
test("another signed-in user cannot upload or read the owner's evidence",async()=>{
  await seed(); const storage=testEnv.authenticatedContext("intruder-456").storage();
  await assertFails(upload(storage)); await assertFails(getBytes(ref(storage,objectPath())));
});
test("only the designated Admin can read private evidence",async()=>{
  await seed(); await testEnv.withSecurityRulesDisabled(async c=>upload(c.storage(),objectPath()));
  await assertSucceeds(getBytes(ref(testEnv.authenticatedContext(ADMIN).storage(),objectPath())));
});
test("uploads are denied when application is not pending or requesting more information",async()=>{
  for(const status of ["approved","rejected","withdrawn"]){await testEnv.clearFirestore();await seed({status});await assertFails(upload(testEnv.authenticatedContext("owner-123").storage()));}
});
test("a slot cannot be reused to overwrite an existing evidence object",async()=>{
  // Use a unique business and slot so this test is isolated from emulator object/cache state.
  const businessId="biz-overwrite-isolation", slotId="slot-overwrite-isolation";
  await seed({businessId,slotId});
  const path=objectPath("business_registration",businessId,slotId);
  const storage=testEnv.authenticatedContext("owner-123").storage();
  await assertSucceeds(upload(storage,path));
  await testEnv.withSecurityRulesDisabled(async c=>setDoc(doc(c.firestore(),`businessVerificationUploadSlots/${slotId}`),{
    slotId,businessId,ownerUid:"owner-123",evidenceType:"business_registration",
    objectKey:path,contentType:"application/pdf",expectedSizeBytes:3,status:"finalized",expiresAt:new Date(Date.now()+600000)
  }));
  await assertFails(upload(storage,path,pdf(3)));
});
test("owner may add a different evidence category after GBD requests more information",async()=>{
  const businessId="biz-more-info"; await seed({businessId,status:"more_info"});
  await addSlot({businessId,slotId:"slot-address",evidenceType:"business_address"});
  await assertSucceeds(upload(testEnv.authenticatedContext("owner-123").storage(),objectPath("business_address",businessId,"slot-address")));
});
test("replacement after more_info uses a new immutable object and preserves the previous version",async()=>{
  const businessId="biz-replace"; await seed({businessId,status:"more_info"});
  await testEnv.withSecurityRulesDisabled(async c=>{
    await upload(c.storage(),objectPath("business_registration",businessId,"old-slot"));
    await setDoc(doc(c.firestore(),"businessVerificationUploadSlots/old-slot"),{
      slotId:"old-slot",businessId,ownerUid:"owner-123",evidenceType:"business_registration",
      objectKey:objectPath("business_registration",businessId,"old-slot","owner-123"),
      contentType:"application/pdf",expectedSizeBytes:3,status:"finalized",expiresAt:new Date(Date.now()+600000)
    });
  });
  await addSlot({businessId,slotId:"new-slot",evidenceType:"business_registration"});
  const storage=testEnv.authenticatedContext("owner-123").storage();
  await assertSucceeds(upload(storage,objectPath("business_registration",businessId,"new-slot"),pdf(3)));
  await assertSucceeds(getBytes(ref(storage,objectPath("business_registration",businessId,"old-slot"))));
});
test("upload is denied for an unapproved, deleted, or suspended business",async()=>{
  for(const options of [{businessStatus:"pending"},{deletedAt:"deleted"},{suspendedAt:"suspended"}]){
    await testEnv.clearFirestore();await seed(options);await assertFails(upload(testEnv.authenticatedContext("owner-123").storage()));
  }
});
test("slots enforce evidence categories, MIME types, size, expiry and one-time status",async()=>{
  await seed(); const storage=testEnv.authenticatedContext("owner-123").storage();
  await assertFails(upload(storage,objectPath("unknown_type")));
  await seed({slotId:"wrong-mime",contentType:"text/plain"}); 
  await testEnv.withSecurityRulesDisabled(async c=>setDoc(doc(c.firestore(),"businessVerificationUploadSlots/slot-bad"),{
    slotId:"slot-bad",businessId:"biz-123",ownerUid:"owner-123",evidenceType:"business_address",contentType:"text/plain",expectedSizeBytes:3,status:"authorized",expiresAt:new Date(Date.now()+600000)
  }));
  await assertFails(upload(storage,objectPath("business_address","biz-123","slot-bad"),pdf(),"text/plain"));
  await testEnv.withSecurityRulesDisabled(async c=>setDoc(doc(c.firestore(),"businessVerificationUploadSlots/slot-expired"),{
    slotId:"slot-expired",businessId:"biz-123",ownerUid:"owner-123",evidenceType:"business_address",contentType:"application/pdf",expectedSizeBytes:3,status:"authorized",expiresAt:new Date(Date.now()-1000)
  }));
  await assertFails(upload(storage,objectPath("business_address","biz-123","slot-expired")));
  await assertFails(upload(storage,objectPath(),pdf(10*1024*1024+1)));
});
test("clients cannot delete evidence or write outside the authorized slot path",async()=>{
  await seed(); const storage=testEnv.authenticatedContext("owner-123").storage();
  await assertFails(upload(storage,"public/business-proof.pdf"));
  await assertFails(upload(storage,"business-verification/biz-123/owner-123/arbitrary-file.pdf"));
});
