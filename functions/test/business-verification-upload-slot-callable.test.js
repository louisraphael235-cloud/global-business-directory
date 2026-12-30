import test from "node:test";
import assert from "node:assert/strict";
import { createBusinessVerificationUploadSlotHandler } from "../src/business-verification-upload-slot-callable.js";

const OWNER="owner-1", BUSINESS="biz-1";
class FakeHttpsError extends Error { constructor(code,message){super(message);this.code=code;} }
const Timestamp={fromMillis:ms=>({toMillis:()=>ms})};
function fixture({status="pending",ownerId=OWNER,businessStatus="approved",state=null,now=1000,submissionCount=1}={}) {
  const docs=new Map([
    [`businessVerificationApplications/${BUSINESS}`,{businessId:BUSINESS,ownerId,status,submissionCount}],
    [`businesses/${BUSINESS}`,{ownerId,status:businessStatus}]
  ]);
  if(state) docs.set(`businessVerificationApplications/${BUSINESS}/evidenceState/business_registration`,state);
  const ref=key=>({key,collection(name){return ref(key+"/"+name)},doc(id){return ref(key+"/"+id)}});
  const firestore={
    collection(name){return {doc(id){return ref(name+"/"+id)}}},
    async runTransaction(fn){
      const writes=[];
      const tx={
        async get(r){const v=docs.get(r.key);return {exists:v!==undefined,get:k=>v?.[k],data:()=>v};},
        create(r,v){writes.push(["create",r.key,v]);},
        set(r,v){writes.push(["set",r.key,v]);}
      };
      await fn(tx);
      for(const [op,key,value] of writes){if(op==="create"&&docs.has(key))throw new Error("already exists");docs.set(key,value);}
    }
  };
  const handler=createBusinessVerificationUploadSlotHandler({
    firestore,Timestamp,HttpsError:FakeHttpsError,makeId:()=>"slot-unique",now:()=>now
  });
  return {handler,docs};
}
const request=(data={},uid=OWNER)=>({auth:uid?{uid}:null,data:{businessId:BUSINESS,evidenceType:"business_registration",contentType:"application/pdf",sizeBytes:1024,...data}});

test("authorizes a unique private upload slot for the owning business",async()=>{
  const f=fixture(); const result=await f.handler(request());
  assert.equal(result.success,true);
  assert.equal(result.objectKey,"business-verification/biz-1/owner-1/business_registration/slot-unique");
  assert.equal(f.docs.get("businessVerificationUploadSlots/slot-unique").status,"authorized");
  assert.equal(f.docs.get("businessVerificationApplications/biz-1/evidenceState/business_registration").status,"uploading");
});

test("rejects unauthenticated users, other owners, and ineligible businesses",async()=>{
  await assert.rejects(fixture().handler(request({},null)),e=>e.code==="unauthenticated");
  await assert.rejects(fixture({ownerId:"someone-else"}).handler(request()),e=>e.code==="permission-denied");
  await assert.rejects(fixture({businessStatus:"pending"}).handler(request()),e=>e.code==="failed-precondition");
});

test("allows a first upload while pending but prevents another active slot",async()=>{
  const f=fixture(); await f.handler(request());
  await assert.rejects(f.handler(request()),e=>e.code==="failed-precondition");
});

test("permits replacement only after GBD requests more information",async()=>{
  const active={status:"active",slotId:"old-slot"};
  await assert.rejects(fixture({state:active,status:"pending"}).handler(request()),e=>e.code==="failed-precondition");
  const f=fixture({state:active,status:"more_info"});
  assert.equal((await f.handler(request())).success,true);
  const resubmitted=fixture({state:active,status:"pending",submissionCount:2});
  assert.equal((await resubmitted.handler(request())).success,true);
});

test("rejects invalid evidence type, MIME type and oversized uploads",async()=>{
  await assert.rejects(fixture().handler(request({evidenceType:"passport"})),e=>e.code==="invalid-argument");
  await assert.rejects(fixture().handler(request({contentType:"text/plain"})),e=>e.code==="invalid-argument");
  await assert.rejects(fixture().handler(request({sizeBytes:10*1024*1024+1})),e=>e.code==="invalid-argument");
});
