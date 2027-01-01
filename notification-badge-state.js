/** Count unread recipient-scoped notification documents from a Firestore snapshot. */
export function countUnreadNotificationDocs(docs) {
  if (!Array.isArray(docs)) return 0;
  return docs.reduce((count, doc) => {
    const data = typeof doc?.data === "function" ? doc.data() : doc;
    return count + (data && data.readAt == null ? 1 : 0);
  }, 0);
}
