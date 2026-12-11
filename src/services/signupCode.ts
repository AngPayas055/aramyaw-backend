import { createHmac, randomInt } from "node:crypto";
import SignupCode from "../models/SignupCode.ts";

const codeLifetimeMs = 10 * 60 * 1000;
const resendDelayMs = 60 * 1000;
const maxAttempts = 5;

export function normalizeSignupEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? email
    : null;
}

export function isDuplicateKey(error: unknown) {
  return typeof error === "object" && error !== null &&
    "code" in error && error.code === 11000;
}

function codeDigest(key: string, scope: string, code: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured.");

  return createHmac("sha256", secret)
    .update(JSON.stringify([scope, key, code]))
    .digest("hex");
}

async function issueCode(key: string, scope: string) {
  const code = randomInt(1_000_000).toString().padStart(6, "0");
  const digest = codeDigest(key, scope, code);
  const now = Date.now();
  const expiresAt = new Date(now + codeLifetimeMs);

  try {
    await SignupCode.updateOne(
      { _id: key, resendAfter: { $lte: new Date(now) } },
      {
        $set: {
          digest,
          expiresAt,
          resendAfter: new Date(now + resendDelayMs),
          attempts: 0,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    // An active cooldown makes the upsert collide with the existing challenge ID.
    if (isDuplicateKey(error)) return null;
    throw error;
  }

  return {
    code,
    discard: () => SignupCode.deleteOne({ _id: key, digest, expiresAt }),
  };
}

async function consumeCode(key: string, scope: string, code: string) {
  const digest = codeDigest(key, scope, code);
  const active = {
    _id: key,
    expiresAt: { $gt: new Date() },
    attempts: { $lt: maxAttempts },
  };

  const challenge = await SignupCode.findOneAndUpdate(
    active,
    { $inc: { attempts: 1 } },
    { returnDocument: "after" },
  );

  if (!challenge || challenge.digest !== digest) return false;

  const result = await SignupCode.deleteOne({
    _id: key,
    digest,
    expiresAt: { $eq: challenge.expiresAt, $gt: new Date() },
  });
  return result.deletedCount === 1;
}

export function issueSignupCode(email: string) {
  return issueCode(email, "signup-email");
}

export function consumeSignupCode(email: string, code: string) {
  return consumeCode(email, "signup-email", code);
}

export function issuePlayerDeletionCode(adminId: string, target: string) {
  return issueCode(`player-deletion:${adminId}`, target);
}

export function consumePlayerDeletionCode(adminId: string, target: string, code: string) {
  return consumeCode(`player-deletion:${adminId}`, target, code);
}
