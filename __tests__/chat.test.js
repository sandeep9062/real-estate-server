import { test } from "node:test";
import assert from "node:assert/strict";

// ---- Validation logic (mirrors chatController.chat) ----

function validateMessage(message) {
  if (!message || typeof message !== "string" || message.trim().length === 0) {
    return { status: 400, code: "MISSING_MESSAGE" };
  }
  if (message.trim().length > 1000) {
    return { status: 400, code: "MESSAGE_TOO_LONG" };
  }
  return null;
}

// Rate limiter key generator (mirrors chatRoutes.chatLimiter.keyGenerator)
function keyGenerator(req) {
  if (req.user && req.user._id) return `user:${req.user._id}`;
  return `ip:${req.ip}`;
}

test("validateMessage: missing message returns 400 MISSING_MESSAGE", () => {
  const result = validateMessage(null);
  assert.equal(result.status, 400);
  assert.equal(result.code, "MISSING_MESSAGE");

  const result2 = validateMessage("");
  assert.equal(result2.status, 400);
  assert.equal(result2.code, "MISSING_MESSAGE");

  const result3 = validateMessage("   ");
  assert.equal(result3.status, 400);
  assert.equal(result3.code, "MISSING_MESSAGE");
});

test("validateMessage: message too long returns 400 MESSAGE_TOO_LONG", () => {
  const long = "x".repeat(1001);
  const result = validateMessage(long);
  assert.equal(result.status, 400);
  assert.equal(result.code, "MESSAGE_TOO_LONG");
});

test("validateMessage: valid message returns null", () => {
  assert.equal(validateMessage("hello"), null);
  assert.equal(validateMessage("  hi there  "), null);
});

test("keyGenerator: logged-in user uses user: prefix", () => {
  const req = { user: { _id: "abc123" }, ip: "1.2.3.4" };
  assert.equal(keyGenerator(req), "user:abc123");
});

test("keyGenerator: guest uses ip: prefix", () => {
  const req = { user: null, ip: "1.2.3.4" };
  assert.equal(keyGenerator(req), "ip:1.2.3.4");
});

test("keyGenerator: no user object falls back to ip", () => {
  const req = { ip: "10.0.0.1" };
  assert.equal(keyGenerator(req), "ip:10.0.0.1");
});