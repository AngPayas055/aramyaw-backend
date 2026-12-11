import type { Request, Response } from "express";
import mongoose from "mongoose";
import Player from "../models/Player.ts";
import TeamJoinRequest from "../models/TeamJoinRequest.ts";
import User from "../models/User.ts";
import { sendCommonEmail } from "../services/email.ts";
import { consumePlayerDeletionCode, issuePlayerDeletionCode } from "../services/signupCode.ts";

type DeletionRequest = Request & {
  user?: { id: string; email: string };
};

function getDeletionTarget(req: DeletionRequest, res: Response) {
  const { kind, id } = req.params;
  if ((kind !== "account" && kind !== "roster") ||
      typeof id !== "string" || !mongoose.isObjectIdOrHexString(id)) {
    res.status(400).json({ message: "Invalid player deletion target." });
    return null;
  }
  const playerId = id.toLowerCase();
  return { kind, playerId, scope: `${kind}:${playerId}` };
}

export async function sendPlayerDeletionCode(req: DeletionRequest, res: Response) {
  const target = getDeletionTarget(req, res);
  if (!target) return;
  const admin = req.user!;

  const player = target.kind === "account"
    ? await User.findOne({ _id: target.playerId, role: "player" }).select("firstName lastName")
    : await Player.findById(target.playerId).select("firstName lastName");
  if (!player) {
    res.status(404).json({ message: "Player not found." });
    return;
  }

  const challenge = await issuePlayerDeletionCode(admin.id, target.scope);
  if (!challenge) {
    res.status(429).json({ message: "Please wait one minute between code requests." });
    return;
  }

  try {
    const action = target.kind === "account" ? "registered account" : "season roster entry";
    const playerName = `${player.firstName} ${player.lastName}`
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    await sendCommonEmail(
      [admin.email],
      "Confirm Aramyaw player deletion",
      `<p>Use <strong>${challenge.code}</strong> to delete the ${action} for ${playerName}.</p>
      <p>This code expires in 10 minutes. If you did not request it, ignore this email.</p>`,
    );
  } catch (error) {
    await challenge.discard();
    console.error("Player deletion code delivery failed:", error);
    res.status(503).json({ message: "Could not send the verification code. Please try again." });
    return;
  }

  res.json({ message: "Verification code sent to your admin email." });
}

export async function deletePlayerAsAdmin(req: DeletionRequest, res: Response) {
  const target = getDeletionTarget(req, res);
  if (!target) return;

  const { code } = req.body ?? {};
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
    res.status(400).json({ message: "Enter the six-digit verification code." });
    return;
  }
  if (!await consumePlayerDeletionCode(req.user!.id, target.scope, code)) {
    res.status(400).json({ message: "This code is invalid or expired. Request another code if needed." });
    return;
  }

  const deleted = target.kind === "roster"
    ? (await Player.deleteOne({ _id: target.playerId })).deletedCount === 1
    : await mongoose.connection.transaction(async (session) => {
        const result = await User.deleteOne({ _id: target.playerId, role: "player" }, { session });
        if (result.deletedCount !== 1) return false;

        await Player.deleteMany({ userAccount: target.playerId }, { session });
        await TeamJoinRequest.deleteMany({ player: target.playerId }, { session });
        return true;
      });
  if (!deleted) {
    res.status(404).json({ message: "Player not found." });
    return;
  }

  res.sendStatus(204);
}
