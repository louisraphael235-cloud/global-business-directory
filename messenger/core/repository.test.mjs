import test from "node:test";
import assert from "node:assert/strict";
import { createMessengerRepository } from "./repository.mjs";

function createFakeSdk({ failPreview = false } = {}) {
  const calls = [];
  const sdk = {
    collection: (...args) => ({ kind: "collection", args }),
    doc: (...args) => ({ kind: "doc", args }),
    query: (...args) => ({ kind: "query", args }),
    where: (...args) => ({ kind: "where", args }),
    orderBy: (...args) => ({ kind: "orderBy", args }),
    onSnapshot: (ref, next, error) => {
      calls.push(["onSnapshot", ref]);
      if (ref.kind === "query" && ref.args.some(item => item?.kind === "orderBy")) {
        const row = { id: "m1", data: () => ({ senderId: "u2", text: "Hello" }) };
        next({ docs: [row], docChanges: () => [{ type: "added", doc: row }] });
      }
      return () => calls.push(["unsubscribe"]);
    },
    addDoc: async (ref, payload) => { calls.push(["addDoc", ref, payload]); return { id: "m-new" }; },
    getDoc: async ref => ({ id: "c1", exists: () => true, data: () => ({ customerId: "u1", ownerId: "u2", participants: ["u1", "u2"] }) }),
    updateDoc: async (ref, patch) => { calls.push(["updateDoc", ref, patch]); if (failPreview && Object.hasOwn(patch, "lastMessage")) throw new Error("permission denied"); },
    serverTimestamp: () => ({ serverTimestamp: true }),
    arrayUnion: value => ({ arrayUnion: value }),
    arrayRemove: value => ({ arrayRemove: value }),
    increment: value => ({ increment: value })
  };
  return { sdk, calls };
}

test("watches only conversations containing the signed-in member", () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  const stop = repo.watchConversations("u1", () => {});
  assert.equal(typeof stop, "function");
  const query = calls[0][1];
  assert.equal(query.kind, "query");
  assert.equal(query.args[1].args[0], "participants");
  assert.equal(query.args[1].args[2], "u1");
});

test("watches messages in chronological order", () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  repo.watchMessages("c1", () => {});
  const query = calls[0][1];
  assert.equal(query.args[1].kind, "orderBy");
  assert.deepEqual(query.args[1].args, ["createdAt", "asc"]);
});

test("sends a text message and updates the other participant unread count", async () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  const sent = await repo.sendMessage("c1", { uid: "u1", displayName: "Member" }, {
    text: "Hello",
    conversation: { participants: ["u1", "u2"] }
  });
  assert.equal(sent.id, "m-new");
  const add = calls.find(call => call[0] === "addDoc");
  assert.equal(add[2].senderId, "u1");
  assert.equal(add[2].text, "Hello");
  const preview = calls.find(call => call[0] === "updateDoc");
  assert.equal(preview[2].lastMessage, "Hello");
  assert.deepEqual(preview[2]["unreadCounts.u2"], { increment: 1 });
});

test("does not attempt to write unsupported video attachment fields", async () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  await assert.rejects(
    repo.sendMessage("c1", { uid: "u1" }, { text: "", mediaType: "video", mediaUrl: "https://res.cloudinary.com/xx3luuyj/video/upload/x.mp4" }),
    /Only image and audio attachments/
  );
  assert.equal(calls.some(call => call[0] === "addDoc"), false);
});

test("uses participant-scoped array transforms for archive and mute", async () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  await repo.changeParticipantFlag("c1", "u1", "archivedBy", true);
  await repo.changeParticipantFlag("c1", "u1", "mutedBy", false);
  assert.deepEqual(calls[0][2], { archivedBy: { arrayUnion: "u1" } });
  assert.deepEqual(calls[1][2], { mutedBy: { arrayRemove: "u1" } });
});

test("edits and deletes messages using only fields allowed by the current rules", async () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  await repo.editMessage("c1", "m1", "Updated");
  await repo.deleteMessageForEveryone("c1", "m1", "u1");
  assert.deepEqual(Object.keys(calls[0][2]).sort(), ["edited", "editedAt", "text"].sort());
  assert.deepEqual(Object.keys(calls[1][2]).sort(), ["deletedAt", "deletedBy", "deletedForEveryone", "mediaType", "mediaUrl", "text"].sort());
});

test("rejects participant-only updates to unknown fields", async () => {
  const { sdk } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  await assert.rejects(repo.changeParticipantFlag("c1", "u1", "adminOverride", true), /Unsupported conversation preference/);
});

test("normalizes live message snapshots for the existing chat renderer", () => {
  const { sdk } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  let received;
  repo.watchMessages("c1", snapshot => { received = snapshot; });
  assert.equal(received.size, 1);
  assert.equal(received.docs[0].id, "m1");
  assert.deepEqual(received.docs[0].data(), { senderId: "u2", text: "Hello" });
  assert.equal(received.docChanges()[0].type, "added");
  assert.equal(received.docChanges()[0].doc.id, "m1");
});

test("checks conversation membership before creating a message", async () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  await assert.rejects(
    repo.sendMessage("c1", { uid: "u9" }, { text: "Hello" }),
    /not a participant/
  );
  assert.equal(calls.some(call => call[0] === "addDoc"), false);
});

test("persists wallpaper only after confirming conversation membership", async () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  await repo.saveChatWallpaper("c1", "u1", "night");
  const write = calls.find(call => call[0] === "updateDoc");
  assert.deepEqual(write[2], { chatWallpaper: "night", wallpaperUpdatedAt: { serverTimestamp: true } });
});

test("supports participant-scoped pin and archive preferences", async () => {
  const { sdk, calls } = createFakeSdk();
  const repo = createMessengerRepository({ db: "db", sdk });
  await repo.changeParticipantFlag("c1", "u1", "pinnedBy", true);
  await repo.changeParticipantFlag("c1", "u1", "archivedBy", false);
  assert.deepEqual(calls[0][2], { pinnedBy: { arrayUnion: "u1" } });
  assert.deepEqual(calls[1][2], { archivedBy: { arrayRemove: "u1" } });
});

test("does not ask the sender to retry a message when the inbox preview write fails", async () => {
  const { sdk, calls } = createFakeSdk({ failPreview: true });
  const repo = createMessengerRepository({ db: "db", sdk });
  const sent = await repo.sendMessage("c1", { uid: "u1", displayName: "Member" }, {
    text: "Hello",
    conversation: { participants: ["u1", "u2"] }
  });
  assert.equal(sent.id, "m-new");
  assert.equal(sent.previewUpdated, false);
  assert.match(sent.warning, /Message sent, but the conversation preview did not update/);
  assert.equal(calls.filter(call => call[0] === "addDoc").length, 1);
});
