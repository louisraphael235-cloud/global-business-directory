import test from "node:test";
import assert from "node:assert/strict";
import { createSubmitSupportReportHandler } from "../src/support-report-callable.js";

class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
function fixture() {
  const docs = new Map(), reports = [];
  const firestore = {
    collection(name) { return { doc(id) { const key=id || "report-"+(reports.length+1); return { id:key, key:name+"/"+key }; } }; },
    async runTransaction(fn) {
      const pending=[];
      const tx={
        async get(ref) { const value=docs.get(ref.key); return { exists:!!value, get:k=>value?.[k] }; },
        set(ref,value) { pending.push(["set",ref,value]); },
        create(ref,value) { pending.push(["create",ref,value]); }
      };
      await fn(tx);
      for(const [op,ref,value] of pending) { if(op==="set") docs.set(ref.key,value); else reports.push({id:ref.id,...value}); }
    }
  };
  return {docs,reports,firestore};
}
const valid={category:"Other",subject:"Help needed",message:"Please help with this issue.",contactEmail:"",relatedBusiness:""};
function make(f, clock=()=>1_000_000) { return createSubmitSupportReportHandler({firestore:f.firestore,FieldValue:{serverTimestamp:()=>"SERVER_TIME"},HttpsError:FakeHttpsError,now:clock}); }

test("accepts anonymous report and stores server-owned metadata",async()=>{
 const f=fixture(),handler=make(f);const result=await handler({data:valid,rawRequest:{ip:"203.0.113.8"}});
 assert.equal(result.success,true);assert.equal(f.reports.length,1);assert.equal(f.reports[0].reporterUid,"");assert.equal(f.reports[0].createdAt,"SERVER_TIME");
});
test("records authenticated reporter identity from callable auth, not payload",async()=>{
 const f=fixture(),handler=make(f);await handler({auth:{uid:"member-1"},data:{...valid,reporterUid:"attacker"},rawRequest:{ip:"203.0.113.9"}});
 assert.equal(f.reports[0].reporterUid,"member-1");
});
test("rejects malformed fields and unexpected payload claims",async()=>{
 const f=fixture(),handler=make(f);
 await assert.rejects(handler({data:{...valid,status:"Resolved"},rawRequest:{ip:"203.0.113.10"}}),e=>e.code==="invalid-argument");
 await assert.rejects(handler({data:{...valid,message:"x".repeat(3001)},rawRequest:{ip:"203.0.113.10"}}),e=>e.code==="invalid-argument");
});
test("enforces anonymous per-IP report limit",async()=>{
 const f=fixture(),handler=make(f);
 for(let i=0;i<3;i++) await handler({data:valid,rawRequest:{ip:"203.0.113.11"}});
 await assert.rejects(handler({data:valid,rawRequest:{ip:"203.0.113.11"}}),e=>e.code==="resource-exhausted");
 assert.equal(f.reports.length,3);
});
test("enforces authenticated per-account report limit",async()=>{
 const f=fixture(),handler=make(f);
 for(let i=0;i<5;i++) await handler({auth:{uid:"member-2"},data:valid,rawRequest:{ip:"203.0.113."+i}});
 await assert.rejects(handler({auth:{uid:"member-2"},data:valid,rawRequest:{ip:"203.0.113.99"}}),e=>e.code==="resource-exhausted");
 assert.equal(f.reports.length,5);
});
test("requires a trustworthy request IP and hides raw IP from report data",async()=>{
 const f=fixture(),handler=make(f);
 await assert.rejects(handler({data:valid,rawRequest:{}}),e=>e.code==="failed-precondition");
 await handler({data:valid,rawRequest:{ip:"203.0.113.12"}});
 assert.equal(JSON.stringify(f.reports).includes("203.0.113.12"),false);
});

test("resets anonymous and account limits in a new 15-minute window",async()=>{
 const f=fixture();let time=1_000_000;const handler=make(f,()=>time);
 for(let i=0;i<3;i++) await handler({auth:{uid:"member-window"},data:valid,rawRequest:{ip:"203.0.113.44"}});
 await assert.rejects(handler({auth:{uid:"member-window"},data:valid,rawRequest:{ip:"203.0.113.44"}}),e=>e.code==="resource-exhausted");
 time+=15*60*1000;
 const result=await handler({auth:{uid:"member-window"},data:valid,rawRequest:{ip:"203.0.113.44"}});
 assert.equal(result.success,true);
 assert.equal(f.reports.length,4);
});
