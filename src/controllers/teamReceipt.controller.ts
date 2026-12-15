import type { Request, Response } from "express";
import mongoose from "mongoose";
import TeamReceipt from "../models/TeamReceipt.ts";
import Team from "../models/Team.ts";
import Player from "../models/Player.ts";
import Payment from "../models/Payment.ts";
import PlayerPayment from "../models/PlayerPayment.ts";
import type { UserRole } from "../models/User.ts";

type AuthRequest = Request & { user?: { id: string; role: UserRole } };

export async function listReceipts(req: AuthRequest, res: Response) {
  const { teamId } = req.params;
  const user = req.user;
  const allowed = user && mongoose.isObjectIdOrHexString(teamId) && (
    user.role === "admin" ||
    (user.role === "user" && await Team.exists({ _id: teamId, manager: user.id })) ||
    (user.role === "player" && await Player.exists({ team: teamId, userAccount: user.id }))
  );
  if (!allowed) {
    res.status(403).json({ message: "Team access required." });
    return;
  }
  const receipts = await TeamReceipt.find({ team: teamId })
    .select(user.role === "admin" ? "amountCentavos method paidAt referenceNumber remarks" : "amountCentavos method paidAt")
    .sort({ paidAt: -1, createdAt: -1 }).lean();
  res.set("Cache-Control", "no-store").json({ receipts });
}

export async function recordReceipt(req: AuthRequest, res: Response) {
  const { teamId } = req.params;
  const { method, amountCentavos, paidAt, referenceNumber, remarks = "" } = req.body ?? {};
  const date = typeof paidAt === "string" ? new Date(paidAt + "T00:00:00Z") : new Date(NaN);
  if (!Number.isSafeInteger(amountCentavos) || amountCentavos < 1 ||
      !["cash", "gcash"].includes(method) ||
      (method === "gcash" && (typeof referenceNumber !== "string" || !/^[a-z0-9-]{6,100}$/i.test(referenceNumber.trim()))) ||
      typeof remarks !== "string" || remarks.length > 500 ||
      !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== paidAt ||
      date.getTime() > Date.now() + 8 * 3600000) {
    res.status(400).json({ message: "Check the amount, payment date, method and reference." });
    return;
  }
  if (typeof teamId !== "string" || !mongoose.isObjectIdOrHexString(teamId) || !await Team.exists({ _id: teamId })) {
    res.status(404).json({ message: "Team not found." });
    return;
  }
  const reference = method === "gcash" ? referenceNumber.trim().toUpperCase() : undefined;
  const duplicate = { message: "This GCash reference is already in use." };
  const filter = { method, referenceNumber: reference, active: true };
  if (reference && (await Payment.exists(filter) || await PlayerPayment.exists(filter))) {
    res.status(409).json(duplicate);
    return;
  }
  try {
    await TeamReceipt.init();
    const receipt = await TeamReceipt.create({
      team: teamId, recordedBy: req.user?.id, method, amountCentavos,
      referenceNumber: reference, paidAt, remarks: remarks.trim(),
    });
    // A player could have submitted the reference between the check and insert.
    if (reference && await PlayerPayment.exists(filter)) {
      await receipt.deleteOne();
      res.status(409).json(duplicate);
      return;
    }
    res.status(201).json({ receipt });
  } catch (error) {
    if (!(error instanceof mongoose.mongo.MongoServerError && error.code === 11000)) throw error;
    res.status(409).json(duplicate);
  }
}
