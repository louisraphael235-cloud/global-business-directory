import test from "node:test";
import assert from "node:assert/strict";
import { createStartBusinessConversationHandler } from "../src/start-business-conversation-callable.js";
class FakeHttpsError extends Error { constructor(code,message){super(message);this.code=code;} }
function fixture(seed={}) {
 const docs=structuredClone(seed),writes=[];
 const firestore={doc(path){return{path};},async runTransaction(fn){
  const pending=[],tx={async get(ref){const d=docs[ref.path];return{exists:d!==undefined,data:()=>d,get:k=>d?.[k]};},create(ref,value){pending.push([ref.path,value]);}};
  const result=await fn(tx);for(const [path,value] of pending){if(docs[path]!==undefined)throw Error("already exists");docs[path]=value;writes.push(path);}return result;
 }};
 return{docs,writes,firestore,FieldValue:{serverTimestamp:()=>"SERVER_TIME"},HttpsError:FakeHttpsError};
}
const seed=()=>({"businesses/BIZ":{status:"approved",ownerId:"OWNER",businessName:"Example Ltd"},"users/CUSTOMER":{displayName:"Customer",blockedUsers:[]},"users/OWNER":{displayName:"Owner",blockedUsers:[]}});
const call=(f,uid="CUSTOMER",businessId="BIZ")=>createStartBusinessConversationHandler(f)({auth:uid?{uid}:null,data:{businessId}});
test("requires authentication and validates business IDs",async()=>{const f=fixture(seed());await assert.rejects(call(f,null),e=>e.code==="unauthenticated");for(const id of ["","bad/id","x".repeat(129),12])await assert.rejects(call(f,"CUSTOMER",id),e=>e.code==="invalid-argument");assert.equal(f.writes.length,0);});
test("rejects missing, pending, suspended and deleted businesses",async()=>{for(const business of [undefined,{status:"pending",ownerId:"OWNER"},{status:"approved",ownerId:"OWNER",suspendedAt:"x"},{status:"approved",ownerId:"OWNER",deletedAt:"x"}]){const data=seed();if(business)data["businesses/BIZ"]=business;else delete data["businesses/BIZ"];const f=fixture(data);await assert.rejects(call(f),e=>e.code==="failed-precondition");assert.equal(f.writes.length,0);}});
test("rejects suspended customer or owner",async()=>{for(const path of ["accountControls/CUSTOMER","accountControls/OWNER"]){const data=seed();data[path]={status:"suspended"};const f=fixture(data);await assert.rejects(call(f),e=>["permission-denied","failed-precondition"].includes(e.code));assert.equal(f.writes.length,0);}});
test("rejects self-owned business and blocks in either direction",async()=>{const self=seed();self["businesses/BIZ"].ownerId="CUSTOMER";await assert.rejects(call(fixture(self)),e=>e.code==="failed-precondition");for(const [path,blocked] of [["users/CUSTOMER",["OWNER"]],["users/OWNER",["CUSTOMER"]]]){const data=seed();data[path].blockedUsers=blocked;const f=fixture(data);await assert.rejects(call(f),e=>e.code==="permission-denied");assert.equal(f.writes.length,0);}});
test("creates a conversation using trusted names and reuses it safely",async()=>{const f=fixture(seed());assert.deepEqual(await call(f),{conversationId:"BIZ_CUSTOMER",reused:false});const saved=f.docs["conversations/BIZ_CUSTOMER"];assert.equal(saved.ownerId,"OWNER");assert.equal(saved.customerName,"Customer");assert.deepEqual(saved.participants,["CUSTOMER","OWNER"]);assert.equal(saved.createdAt,"SERVER_TIME");assert.deepEqual(await call(f),{conversationId:"BIZ_CUSTOMER",reused:true});assert.equal(f.writes.length,1);});
test("rejects existing conversation with mismatched participants",async()=>{const data=seed();data["conversations/BIZ_CUSTOMER"]={businessId:"BIZ",participants:["CUSTOMER","ATTACKER"]};const f=fixture(data);await assert.rejects(call(f),e=>e.code==="permission-denied");assert.equal(f.writes.length,0);});
