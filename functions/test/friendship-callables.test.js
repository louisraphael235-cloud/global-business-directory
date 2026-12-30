import test from "node:test";
import assert from "node:assert/strict";
import { createAcceptFriendRequestHandler, createUnfriendHandler } from "../src/friendship-callables.js";

class FakeHttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
function fixture(seed = {}) {
  const docs = structuredClone(seed), updates = [];
  const firestore = {
    doc(path) { return { path, async get() { const d=docs[path]; return { exists:d!==undefined, data:()=>d, get:k=>d?.[k] }; } }; },
    async runTransaction(fn) {
      const writes=[];
      const tx={
        async get(ref) { const d=docs[ref.path]; return { exists:d!==undefined, data:()=>d, get:k=>d?.[k] }; },
        set(ref,v) { writes.push(["set",ref.path,v]); },
        update(ref,v) { writes.push(["update",ref.path,v]); },
        delete(ref) { writes.push(["delete",ref.path]); }
      };
      const result=await fn(tx);
      for (const [op,path,value] of writes) {
        if(op==="delete") delete docs[path]; else docs[path]={...(docs[path]||{}),...value};
      }
      return result;
    }
  };
  const realtime={ref:path=>path?({
    get:async()=>({exists:()=>false,val:()=>undefined})
  }):({update:async v=>updates.push(v)})};
  const FieldValue={serverTimestamp:()=>"SERVER_TIME"};
  return {docs,updates,firestore,realtime,FieldValue};
}
const base=()=>({
  "friendRequests/A_B":{senderUid:"A",recipientUid:"B",status:"pending"},
  "users/A":{blockedUsers:[]}, "users/B":{blockedUsers:[]}
});
function deps(f) { return {...f,HttpsError:FakeHttpsError}; }

test("accept callable rejects unauthenticated callers before database work", async()=>{
  const f=fixture(base()), handler=createAcceptFriendRequestHandler(deps(f));
  await assert.rejects(handler({data:{requestId:"A_B"}}), e=>e.code==="unauthenticated");
  assert.equal(f.updates.length,0);
});
test("accept callable validates malformed request IDs", async()=>{
  const f=fixture(base()), handler=createAcceptFriendRequestHandler(deps(f));
  for(const requestId of ["", "bad/id", "x".repeat(129), 42])
    await assert.rejects(handler({auth:{uid:"B"},data:{requestId}}), e=>e.code==="invalid-argument");
  assert.equal(f.updates.length,0);
});
test("accept callable denies a caller who is not the request recipient", async()=>{
  const f=fixture(base()), handler=createAcceptFriendRequestHandler(deps(f));
  await assert.rejects(handler({auth:{uid:"A"},data:{requestId:"A_B"}}), e=>e.code==="permission-denied");
  assert.equal(f.updates.length,0);
});
test("accept callable maps blocked and suspended account states to failed-precondition", async()=>{
  for(const mutate of [
    docs=>{docs["users/A"].blockedUsers=["B"];},
    docs=>{docs["accountControls/B"]={status:"suspended"};}
  ]) {
    const f=fixture(base()); mutate(f.docs);
    const handler=createAcceptFriendRequestHandler(deps(f));
    await assert.rejects(handler({auth:{uid:"B"},data:{requestId:"A_B"}}), e=>e.code==="failed-precondition");
    assert.equal(f.updates.length,0);
  }
});
test("accept callable succeeds for the authenticated recipient", async()=>{
  const f=fixture(base()), handler=createAcceptFriendRequestHandler(deps(f));
  const result=await handler({auth:{uid:"B"},data:{requestId:"A_B"}});
  assert.equal(result.success,true);
  assert.equal(f.docs["friendships/1_A1_B"].status,"active");
});
test("unfriend callable rejects unauthenticated and malformed requests", async()=>{
  const f=fixture(), handler=createUnfriendHandler(deps(f));
  await assert.rejects(handler({data:{targetUid:"B"}}), e=>e.code==="unauthenticated");
  for(const targetUid of ["", "A", "x".repeat(129), 9])
    await assert.rejects(handler({auth:{uid:"A"},data:{targetUid}}), e=>e.code==="invalid-argument");
  assert.equal(f.updates.length,0);
});
test("unfriend callable rejects a nonparticipant without touching grants", async()=>{
  const f=fixture({"friendships/1_A1_C":{memberA:"A",memberB:"B",status:"active"}});
  const handler=createUnfriendHandler(deps(f));
  await assert.rejects(handler({auth:{uid:"C"},data:{targetUid:"A"}}), e=>e.code==="permission-denied");
  assert.equal(f.updates.length,0);
});
test("unfriend callable succeeds for a friendship member", async()=>{
  const f=fixture({"friendships/1_A1_B":{memberA:"A",memberB:"B",status:"active"}});
  const handler=createUnfriendHandler(deps(f));
  const result=await handler({auth:{uid:"A"},data:{targetUid:"B"}});
  assert.equal(result.success,true);
  assert.equal(f.docs["friendships/1_A1_B"],undefined);
});
test("unexpected backend failures are returned as internal errors", async()=>{
  const f=fixture(base()); f.realtime.ref=path=>path?({get:async()=>({exists:()=>false,val:()=>undefined})}):({update:async()=>{throw new Error("offline");}});
  const handler=createAcceptFriendRequestHandler(deps(f));
  await assert.rejects(handler({auth:{uid:"B"},data:{requestId:"A_B"}}), e=>e.code==="internal");
});
