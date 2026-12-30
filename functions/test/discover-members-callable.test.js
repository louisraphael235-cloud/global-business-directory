import test from "node:test";
import assert from "node:assert/strict";
import { createGetDiscoverableMembersHandler } from "../src/discover-members-callable.js";

class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
function fixture(seed = {}, pageDocs = []) {
  const docs = structuredClone(seed);
  let cursor = null;
  const firestore = {
    doc(path) { return { path, async get() { const d=docs[path]; return { exists:d!==undefined, get:k=>d?.[k], data:()=>d }; } }; },
    collection(name) {
      const q = { where(){return q;}, orderBy(){return q;}, limit(){return q;}, startAfter(value){cursor=value;return q;},
        async get(){const start=cursor?pageDocs.findIndex(d=>d.id===cursor)+1:0;const selected=pageDocs.slice(start,start+100);return {docs:selected.map(d=>({id:d.id,data:()=>d.data})),size:selected.length,empty:selected.length===0};} };
      return q;
    },
    async getAll(...refs) { return refs.map(ref=>{const d=docs[ref.path];return {exists:d!==undefined,get:k=>d?.[k],data:()=>d};}); }
  };
  return {firestore,getCursor:()=>cursor};
}
const profile=(displayName,extra={})=>({discoverable:true,displayName,username:"member",profilePhoto:"https://res.cloudinary.com/demo/image/upload/a.jpg",bio:"Hello",city:"Toronto",country:"Canada",privateEmail:"secret@example.com",...extra});
const deps=f=>({firestore:f.firestore,HttpsError:FakeHttpsError});

test("discovery requires authentication and an active viewer account",async()=>{
  const f=fixture({"users/A":{blockedUsers:[]}});
  const handler=createGetDiscoverableMembersHandler(deps(f));
  await assert.rejects(handler({data:{}}),e=>e.code==="unauthenticated");
  f.firestore.doc=()=>({get:async()=>({exists:false})});
  await assert.rejects(handler({auth:{uid:"A"},data:{}}),e=>e.code==="permission-denied");
});

test("discovery excludes blocks in both directions and disabled accounts",async()=>{
  const docs={
    "users/A":{blockedUsers:["B"]},
    "users/B":{blockedUsers:[]},
    "users/C":{blockedUsers:["A"]},
    "users/D":{blockedUsers:[]},
    "users/E":{blockedUsers:[]},
    "accountControls/D":{status:"disabled"},
    "publicProfiles/B":profile("Blocked by viewer"),
    "publicProfiles/C":profile("Blocked viewer"),
    "publicProfiles/D":profile("Disabled"),
    "publicProfiles/E":profile("Visible")
  };
  const page=["B","C","D","E"].map(id=>({id,data:docs["publicProfiles/"+id]}));
  const f=fixture(docs,page);
  const result=await createGetDiscoverableMembersHandler(deps(f))({auth:{uid:"A"},data:{}});
  assert.deepEqual(result.members.map(m=>m.uid),["E"]);
});

test("discovery returns only allowlisted sanitized public fields",async()=>{
  const docs={"users/A":{blockedUsers:[]},"users/B":{blockedUsers:[]},"publicProfiles/B":profile("Visible")};
  const f=fixture(docs,[{id:"B",data:docs["publicProfiles/B"]}]);
  const result=await createGetDiscoverableMembersHandler(deps(f))({auth:{uid:"A"},data:{}});
  assert.deepEqual(Object.keys(result.members[0]).sort(),["bio","displayName","profilePhoto","uid","username"]);
  assert.equal(JSON.stringify(result).includes("secret@example.com"),false);
});

test("discovery rejects malformed cursors",async()=>{
  const f=fixture({"users/A":{blockedUsers:[]}});
  const handler=createGetDiscoverableMembersHandler(deps(f));
  for(const cursor of ["/bad","x".repeat(129),42]) await assert.rejects(handler({auth:{uid:"A"},data:{cursor}}),e=>e.code==="invalid-argument");
});
