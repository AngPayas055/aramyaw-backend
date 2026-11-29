import mongoose from "mongoose";
import Player from "../models/Player.js";
import User from "../models/User.js";
import { isValidBirthDate } from "./playerProfile.controller.js";
export async function listPlayerAccounts(req, res) {
    const page = Number(req.query.page ?? 1);
    const search = req.query.search ?? "";
    const pageSize = 10;
    if (!Number.isSafeInteger(page) ||
        page < 1 ||
        page > Math.floor(Number.MAX_SAFE_INTEGER / pageSize) ||
        typeof search !== "string" ||
        search.length > 100) {
        res.status(400).json({ message: "Invalid player account filters." });
        return;
    }
    const query = search.trim();
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const filter = {
        role: "player",
        ...(query && {
            $or: [
                { email: pattern },
                {
                    $expr: {
                        $regexMatch: {
                            input: { $concat: ["$firstName", " ", "$lastName"] },
                            regex: pattern,
                        },
                    },
                },
            ],
        }),
    };
    try {
        const [accounts, total] = await Promise.all([
            User.find(filter)
                .select("firstName lastName email +birthDate identityVerifiedAt")
                .sort({ createdAt: -1, _id: -1 })
                .skip((page - 1) * pageSize)
                .limit(pageSize)
                .lean(),
            User.countDocuments(filter),
        ]);
        const rosterAccounts = await Player.distinct("userAccount", {
            userAccount: { $in: accounts.map((account) => account._id) },
        });
        const joined = new Set(rosterAccounts.map(String));
        res.set("Cache-Control", "no-store").json({
            total,
            accounts: accounts.map((account) => ({
                _id: account._id,
                firstName: account.firstName,
                lastName: account.lastName,
                email: account.email,
                birthDate: account.birthDate,
                verified: Boolean(account.identityVerifiedAt),
                joinedTeam: joined.has(String(account._id)),
            })),
        });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not load player accounts." });
    }
}
export async function verifyPlayerAccount(req, res) {
    const { accountId } = req.params;
    const { firstName, lastName, birthDate } = req.body ?? {};
    const reviewer = req.user?.id;
    if (!reviewer || !mongoose.isObjectIdOrHexString(reviewer)) {
        res.status(401).json({ message: "Please sign in again." });
        return;
    }
    if (!mongoose.isObjectIdOrHexString(accountId) ||
        typeof firstName !== "string" ||
        typeof lastName !== "string" ||
        !isValidBirthDate(birthDate)) {
        res.status(400).json({
            message: "A valid player identity and birthdate are required.",
        });
        return;
    }
    try {
        const verified = await mongoose.connection.transaction(async (session) => {
            const account = await User.findOne({
                _id: accountId,
                role: "player",
                firstName,
                lastName,
                birthDate,
            }).session(session);
            if (!account)
                return false;
            account.identityVerifiedAt ??= new Date();
            account.identityVerifiedBy ??= new mongoose.Types.ObjectId(reviewer);
            await account.save({ session });
            await Player.updateMany({ userAccount: account._id, firstName, lastName, birthDate }, {
                $set: {
                    verificationStatus: "verified",
                    verifiedAt: account.identityVerifiedAt,
                    verifiedBy: account.identityVerifiedBy,
                },
            }, { session });
            return true;
        });
        if (!verified) {
            res.status(409).json({
                message: "Player details changed. Refresh and review them again.",
            });
            return;
        }
        res.json({ message: "Player account verified." });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not verify the player account." });
    }
}
