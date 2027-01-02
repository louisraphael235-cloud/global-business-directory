import test from "node:test";
import assert from "node:assert/strict";
import { createStartBusinessConversationHandler } from "../src/start-business-conversation-callable.js";

class FakeHttpsError extends Error { constructor(code,message){super(message);this.code=code;} }
function fixture(overrides={}) {
 const docs={
  "businesses/shop":{status:"approved",ownerId:"owner",businessName:"Shop"},
  "users/customer":{displayName:"Customer",blockedUsers:[]},
  "users/owner":{displayName:"Owner",blockedUsers:[]},
  ...overrides
 };
 const firestore={
  doc(path){return {path,async get(){const value=docs[path];return{exists:value!==undefined,data:()=>value,get:key=>value?.[key]}}};},
  async runTransaction(fn){
   const writes=[];
   const tx={
    async get(ref){const value=docs[ref.path];return{exists:value!==undefined,data:()=>value,get:key=>value?.[key]};},
    create(ref,value){if(docs[ref.path]!==undefined)throw new Error("already exists");writes.push([ref.path,value]);}
   };
   const result=await fn(tx);for(const [path,value] of writes)docs[path]=value;return result;
  }
 };
 return {docs,firestore};
}
const deps=f=>({...f,FieldValue:{serverTimestamp:()=>"SERVER_TIME"},HttpsError:FakeHttpsError});
const call=(handler,uid="customer",businessId="shop")=>handler({auth:uid?{uid,token:{}}:null,data:{businessId}});

test("requires authentication and validates business ID",async()=>{
 const f=fixture(),h=createStartBusinessConversationHandler(deps(f));
 await assert.rejects(call(h,null),e=>e.code==="unauthenticated");
 for(const businessId of ["","a/b",42,"x".repeat(129)]) await assert.rejects(call(h,"customer",businessId),e=>e.code==="invalid-argument");
});
test("rejects unapproved or missing businesses",async()=>{
 for(const seed of [{"businesses/shop":{status:"pending",ownerId:"owner"}},{}]){
  const f=fixture(seed),h=createStartBusinessConversationHandler(deps(f));
  await assert.rejects(call(h),e=>e.code==="not-found");
 }
});
test("rejects owner messaging own business and unavailable owner",async()=>{
 let f=fixture(),h=createStartBusinessConversationHandler(deps(f));
 await assert.rejects(call(h,"owner"),e=>e.code==="failed-precondition");
 f=fixture({"accountControls/owner":{status:"suspended"}});h=createStartBusinessConversationHandler(deps(f));
 await assert.rejects(call(h),e=>e.code==="failed-precondition");
});
test("rejects blocked pairs in either direction",async()=>{
 for(const seed of [{"users/customer":{blockedUsers:["owner"]}},{"users/owner":{blockedUsers:["customer"]}}]){
  const f=fixture(seed),h=createStartBusinessConversationHandler(deps(f));
  await assert.rejects(call(h),e=>e.code==="permission-denied");
 }
});
test("creates conversation using authoritative server-side names",async()=>{
 const f=fixture(),h=createStartBusinessConversationHandler(deps(f));
 const result=await call(h);
 assert.equal(result.conversationId,"shop_customer");
 assert.equal(result.businessName,"Shop");
 assert.equal(result.ownerName,"Owner");
 assert.deepEqual(f.docs["conversations/shop_customer"].participants,["customer","owner"]);
 assert.equal(f.docs["conversations/shop_customer"].createdAt,"SERVER_TIME");
});
test("reuses an existing valid conversation without overwriting it",async()=>{
 const existing={businessId:"shop",customerId:"customer",ownerId:"owner",businessName:"Shop",customerName:"Customer",ownerName:"Owner",participants:["customer","owner"],lastMessage:"hello"};
 const f=fixture({"conversations/shop_customer":existing}),h=createStartBusinessConversationHandler(deps(f));
 const result=await call(h);
 assert.equal(result.existing,true);
 assert.equal(f.docs["conversations/shop_customer"].lastMessage,"hello");
});
