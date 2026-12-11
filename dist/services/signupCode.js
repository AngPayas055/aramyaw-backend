import { createHmac, randomInt } from "node:crypto";
import SignupCode from "../models/SignupCode.js";
const codeLifetimeMs = 10 * 60 * 1000;
const resendDelayMs = 60 * 1000;
const maxAttempts = 5;
export function normalizeSignupEmail(value) {
    const email = typeof value === "string" ? value.trim().toLowerCase() : "";
    return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ? email
        : null;
}
export function isDuplicateKey(error) {
    return typeof error === "object" && error !== null &&
        "code" in error && error.code === 11000;
}
function codeDigest(key, scope, code) {
    const secret = process.env.JWT_SECRET;
    if (!secret)
        throw new Error("JWT_SECRET is not configured.");
    return createHmac("sha256", secret)
        .update(JSON.stringify([scope, key, code]))
        .digest("hex");
}
async function issueCode(key, scope) {
    const code = randomInt(1_000_000).toString().padStart(6, "0");
    const digest = codeDigest(key, scope, code);
    const now = Date.now();
    const expiresAt = new Date(now + codeLifetimeMs);
    try {
        await SignupCode.updateOne({ _id: key, resendAfter: { $lte: new Date(now) } }, {
            $set: {
                digest,
                expiresAt,
                resendAfter: new Date(now + resendDelayMs),
                attempts: 0,
            },
        }, { upsert: true });
    }
    catch (error) {
        // An active cooldown makes the upsert collide with the existing challenge ID.
        if (isDuplicateKey(error))
            return null;
        throw error;
    }
    return {
        code,
        discard: () => SignupCode.deleteOne({ _id: key, digest, expiresAt }),
    };
}
async function consumeCode(key, scope, code) {
    const digest = codeDigest(key, scope, code);
    const active = {
        _id: key,
        expiresAt: { $gt: new Date() },
        attempts: { $lt: maxAttempts },
    };
    const challenge = await SignupCode.findOneAndUpdate(active, { $inc: { attempts: 1 } }, { returnDocument: "after" });
    if (!challenge || challenge.digest !== digest)
        return false;
    const result = await SignupCode.deleteOne({
        _id: key,
        digest,
        expiresAt: { $eq: challenge.expiresAt, $gt: new Date() },
    });
    return result.deletedCount === 1;
}
export function issueSignupCode(email) {
    return issueCode(email, "signup-email");
}
export function consumeSignupCode(email, code) {
    return consumeCode(email, "signup-email", code);
}
export function issuePlayerDeletionCode(adminId, target) {
    return issueCode(`player-deletion:${adminId}`, target);
}
export function consumePlayerDeletionCode(adminId, target, code) {
    return consumeCode(`player-deletion:${adminId}`, target, code);
}
