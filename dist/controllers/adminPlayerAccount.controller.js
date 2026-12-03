import mongoose from "mongoose";
import Player from "../models/Player.js";
import User from "../models/User.js";
import { isValidBirthDate } from "./playerProfile.controller.js";
import Division from "../models/Division.js";
import Team from "../models/Team.js";
import { ageAt, accountStatusFields, parsePlayerStatus, playerAccountStatus } from "../services/playerStatus.js";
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
                .select("firstName lastName email +birthDate " + accountStatusFields)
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
                ...playerAccountStatus(account),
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
class PlayerAgeConflict extends Error {
    constructor(divisionName) {
        super(`The new birthdate does not meet the age requirements for ${divisionName}.`);
    }
}
export async function savePlayerAccount(accountId, body, reviewer) {
    const status = body.verificationStatus !== undefined || body.playingStatus !== undefined
        ? parsePlayerStatus(body)
        : undefined;
    if (status?.error) {
        return { status: 400, body: { message: status.error } };
    }
    if (status && !mongoose.isObjectIdOrHexString(reviewer)) {
        return { status: 401, body: { message: "Please sign in again." } };
    }
    try {
        return await mongoose.connection.transaction(async (session) => {
            const account = await User.findOne({ _id: accountId, role: "player" })
                .select("firstName lastName +birthDate " + accountStatusFields)
                .session(session);
            if (!account) {
                return { status: 404, body: { message: "Player account not found." } };
            }
            const firstName = body.firstName === undefined ? account.firstName
                : typeof body.firstName === "string" ? body.firstName.trim() : "";
            const lastName = body.lastName === undefined ? account.lastName
                : typeof body.lastName === "string" ? body.lastName.trim() : "";
            const birthDate = body.birthDate === undefined ? account.birthDate : body.birthDate;
            if (!firstName || firstName.length > 80 ||
                !lastName || lastName.length > 80 ||
                ((birthDate !== undefined || status?.values?.verificationStatus === "verified") &&
                    !isValidBirthDate(birthDate))) {
                return { status: 400, body: { message: "Enter valid names and a birthdate." } };
            }
            const birthDateChanged = account.birthDate !== birthDate;
            const identityChanged = account.firstName !== firstName ||
                account.lastName !== lastName || birthDateChanged;
            if (identityChanged) {
                account.set({
                    firstName,
                    lastName,
                    birthDate,
                    identityVerifiedAt: undefined,
                    identityVerifiedBy: undefined,
                });
            }
            if (status?.values) {
                const now = new Date();
                const admin = new mongoose.Types.ObjectId(reviewer);
                const { verificationStatus, ...playing } = status.values;
                if (verificationStatus === "verified") {
                    account.identityVerifiedAt ??= now;
                    account.identityVerifiedBy ??= admin;
                }
                else {
                    account.identityVerifiedAt = undefined;
                    account.identityVerifiedBy = undefined;
                }
                account.set({ ...playing, statusUpdatedBy: admin, statusUpdatedAt: now });
            }
            await account.save({ session });
            if (birthDateChanged && typeof birthDate === "string") {
                const teamIds = await Player.distinct("team", { userAccount: account._id }).session(session);
                const divisionIds = await Team.distinct("division", { _id: { $in: teamIds } }).session(session);
                const divisions = await Division.find({ _id: { $in: divisionIds } }).session(session);
                for (const division of divisions) {
                    const age = ageAt(birthDate, division.ageCutoffDate ?? new Date());
                    if ((division.minAge != null && age < division.minAge) ||
                        (division.maxAge != null && age > division.maxAge)) {
                        throw new PlayerAgeConflict(division.name);
                    }
                }
            }
            if (identityChanged) {
                await Player.updateMany({ userAccount: account._id }, { $set: { firstName, lastName, birthDate } }, { session });
            }
            return {
                status: 200,
                body: {
                    account: {
                        _id: account._id,
                        firstName: account.firstName,
                        lastName: account.lastName,
                        birthDate: account.birthDate,
                        verified: Boolean(account.identityVerifiedAt),
                        ...playerAccountStatus(account),
                    },
                },
            };
        });
    }
    catch (error) {
        if (error instanceof PlayerAgeConflict) {
            return { status: 409, body: { message: error.message } };
        }
        throw error;
    }
}
export async function editPlayerAccount(req, res) {
    const { accountId } = req.params;
    if (typeof accountId !== "string" || !mongoose.isObjectIdOrHexString(accountId)) {
        res.status(400).json({ message: "Invalid player account ID." });
        return;
    }
    try {
        const result = await savePlayerAccount(accountId, req.body ?? {}, req.user?.id);
        res.status(result.status).json(result.body);
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not update the player account." });
    }
}
