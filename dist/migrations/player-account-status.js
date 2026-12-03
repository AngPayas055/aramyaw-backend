import "dotenv/config";
import mongoose from "mongoose";
import Player from "../models/Player.js";
import User from "../models/User.js";
const uri = process.env.MONGO_URI;
if (!uri)
    throw new Error("MONGO_URI is required.");
const apply = process.argv.includes("--apply");
const rosterStatusFields = {
    verificationStatus: 1,
    verifiedAt: 1,
    verifiedBy: 1,
    playingStatus: 1,
    statusReason: 1,
    suspensionUntil: 1,
    statusUpdatedBy: 1,
    statusUpdatedAt: 1,
};
await mongoose.connect(uri);
try {
    let initialized = 0;
    let carriedOver = 0;
    let cleaned = 0;
    const accounts = User.find({ role: "player" }).select("_id").lean().cursor();
    for await (const { _id } of accounts) {
        const migrate = async (session) => {
            const account = await User.findOne({ _id, role: "player" })
                .select("playingStatus")
                .session(session);
            if (!account)
                return { initialized: 0, carriedOver: 0, cleaned: 0 };
            const legacy = account.playingStatus ? null : await Player.findOne({
                userAccount: _id,
                playingStatus: { $in: ["banned", "suspended"] },
            })
                // Ban takes priority. Within a status, use the most recent decision.
                .sort({ playingStatus: 1, statusUpdatedAt: -1, _id: -1 })
                .select("playingStatus statusReason suspensionUntil statusUpdatedBy statusUpdatedAt")
                .session(session);
            const rosterFilter = {
                userAccount: _id,
                $or: Object.keys(rosterStatusFields).map((field) => ({ [field]: { $exists: true } })),
            };
            if (!apply) {
                return {
                    initialized: Number(!account.playingStatus),
                    carriedOver: Number(Boolean(legacy)),
                    cleaned: await Player.countDocuments(rosterFilter),
                };
            }
            const initialize = !account.playingStatus;
            if (initialize) {
                account.set({
                    playingStatus: legacy?.playingStatus ?? "allowed",
                    statusReason: legacy?.statusReason,
                    suspensionUntil: legacy?.suspensionUntil,
                    statusUpdatedBy: legacy?.statusUpdatedBy,
                    statusUpdatedAt: legacy?.statusUpdatedAt,
                });
                await account.save({ session });
            }
            const result = await Player.updateMany(rosterFilter, { $unset: rosterStatusFields }, { session: session ?? undefined });
            return { initialized: Number(initialize), carriedOver: Number(Boolean(legacy)), cleaned: result.modifiedCount };
        };
        const result = apply
            ? await mongoose.connection.transaction(migrate)
            : await migrate(null);
        initialized += result.initialized;
        carriedOver += result.carriedOver;
        cleaned += result.cleaned;
    }
    console.log(apply ? "Migration complete." : "Dry run. Pass --apply to write changes.");
    console.log({ accountsInitialized: initialized, restrictionsCarriedOver: carriedOver, rosterEntriesCleaned: cleaned });
}
finally {
    await mongoose.disconnect();
}
