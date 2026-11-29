import test from "node:test";
import assert from "node:assert/strict";
import { DAY, evaluateAbuse, recordAbuseEvent, protectedSignal, recordObservation, activeSuspension, suspendAccount, restoreAccount, reviewAccount } from "../lib/abuseCore.mjs";
import { createMemoryDb } from "./support/memoryMongo.mjs";
const NOW = Date.UTC(2026, 10, 29);
function fixture() {
  const db = createMemoryDb({});
  const original = db.collection.bind(db);
  db.collection = name => {
    const col = original(name);
    return { ...col, createIndex: async () => "fixture-index", find(query) {
      let cap = Infinity, skip = 0;
      return { sort() { return this; }, limit(n) { cap = n; return this; }, skip(n) { skip = n; return this; },
        async toArray() { return (await col.find(query).toArray()).slice(skip, skip + cap); } };
    } };
  };
  return db;
}
const gifts = () => Array.from({ length: 6 }, (_, i) => ({ _id: String(i), actorId: `donor-${i % 3}`, peerId: "receiver", actorCreatedAt: new Date(NOW - DAY), kind: "transfer", at: new Date(NOW - 1000) }));
test("recent-account funnels flag evidence without declaring ownership or banning", async () => {
  const result = evaluateAbuse(gifts(), NOW);
  assert.equal(result[0].rule, "new-account-funnel");
  assert.equal(result[0].confidence, "review-required");
  const db = fixture();
  for (const [i, event] of gifts().entries()) await recordAbuseEvent(db, { ...event, source: "fixture", eventKey: String(i) }, NOW);
  assert.equal(db.data.abuse_flags.length, 1);
  assert.equal(db.data.account_suspensions.length, 0);
  assert.equal(db.data.users, undefined, "detectors must never change user ban fields");
});
test("shared networks, normal links, unknown ages and old events do not prove alts", () => {
  assert.deepEqual(evaluateAbuse([{ kind: "browser", actorId: "a", peerId: "b", at: NOW }], NOW), []);
  assert.deepEqual(evaluateAbuse(gifts().map(e => ({ ...e, actorCreatedAt: null })), NOW), []);
  assert.deepEqual(evaluateAbuse(gifts().map(e => ({ ...e, at: NOW - 8 * DAY })), NOW), []);
  assert.deepEqual(evaluateAbuse(gifts().map(e => ({ ...e, at: NOW + DAY })), NOW), []);
});
test("reward farming and repeated tier gaps require repeated persisted activity", () => {
  const repeated = Array.from({ length: 5 }, (_, i) => ({ _id: String(i), kind: "transfer", actorId: "a", peerId: "b", at: NOW }));
  assert.equal(evaluateAbuse([...repeated, { kind: "reward", actorId: "a", at: NOW }], NOW)[0].rule, "reward-transfer-pattern");
  const trades = Array.from({ length: 3 }, (_, i) => ({ _id: String(i), kind: "trade", actorId: "a", peerId: "b", tierGiven: 6, tierReceived: 1, at: NOW }));
  assert.equal(evaluateAbuse(trades, NOW)[0].rule, "repeated-tier-imbalanced-trades");
  assert.deepEqual(evaluateAbuse(trades.slice(0, 1), NOW), []);
});
test("lopsided battle streaks flag but balanced rivalry is not flagged", () => {
  const wins = Array.from({ length: 8 }, (_, i) => ({ _id: String(i), kind: "battle", actorId: "a", peerId: "b", at: NOW }));
  assert.equal(evaluateAbuse(wins, NOW)[0].rule, "one-sided-battles");
  assert.deepEqual(evaluateAbuse([...wins, ...wins.map(e => ({ ...e, actorId: "b", peerId: "a" }))], NOW), []);
});
test("retries are idempotent and seven-day event retention is explicit", async () => {
  const db = fixture(), event = { kind: "reward", actorId: "a", source: "fixture", eventKey: "daily-1" };
  await recordAbuseEvent(db, event, NOW); await recordAbuseEvent(db, event, NOW);
  assert.equal(db.data.abuse_events.length, 1);
  assert.equal(+db.data.abuse_events[0].expiresAt, NOW + 7 * DAY);
});
test("owner-applied suspensions expire after 72 hours without timers or removing permanent bans", async () => {
  const db = fixture();
  await assert.rejects(suspendAccount(db, "a", "owner", "bad", NOW));
  await suspendAccount(db, "a", "owner", "Reviewed repeated reward exploitation", NOW);
  assert.ok(await activeSuspension(db, "a", NOW + 3 * DAY - 1));
  assert.ok(!await activeSuspension(db, "a", NOW + 3 * DAY));
  assert.equal(db.data.users, undefined);
  await restoreAccount(db, "a", "owner", NOW + DAY);
  assert.ok(!await activeSuspension(db, "a", NOW + DAY));
  assert.equal(db.data.moderation_audit.length, 2);
});
test("protected signals rotate daily, expire, and expose no hashes in owner reviews", async () => {
  const key = Buffer.from("fixture-key-not-a-real-credential"), hash = protectedSignal(key, "browser", "fixture-browser", NOW);
  assert.notEqual(hash, protectedSignal(key, "browser", "fixture-browser", NOW + DAY));
  const db = fixture();
  await recordObservation(db, { accountId: "a", kind: "browser", hash }, NOW);
  await recordObservation(db, { accountId: "b", kind: "browser", hash }, NOW);
  const review = await reviewAccount(db, "a", NOW);
  assert.equal(review.sharedSignals[0].accountId, "b");
  assert.equal(JSON.stringify(review).includes(hash), false);
  assert.deepEqual((await reviewAccount(db, "a", NOW + 8 * DAY)).sharedSignals, []);
  assert.equal(db.data.account_suspensions.length, 0);
});
