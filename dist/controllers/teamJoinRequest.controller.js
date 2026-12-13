import mongoose from "mongoose";
import Player from "../models/Player.js";
import Division from "../models/Division.js";
import Team from "../models/Team.js";
import TeamJoinRequest from "../models/TeamJoinRequest.js";
import User, {} from "../models/User.js";
import { ageAt } from "../services/playerStatus.js";
import { sendTeamJoinRequestEmail } from "../services/teamRegistrationEmail.js";
export async function listJoinableTeams(req, res) {
    if (req.user?.role !== "player") {
        res.status(403).json({ message: "Player access required." });
        return;
    }
    const { seasonId } = req.params;
    if (!mongoose.isObjectIdOrHexString(seasonId)) {
        res.status(400).json({ message: "Invalid season ID." });
        return;
    }
    const teams = await Team.find({
        season: seasonId,
        status: "approved",
    })
        .select("_id name barangay division")
        .populate("division", "name")
        .sort({ name: 1, _id: 1 })
        .lean();
    res.set("Cache-Control", "no-store").json({ teams });
}
export async function createTeamJoinRequest(req, res) {
    if (req.user?.role !== "player") {
        res.status(403).json({ message: "Player access required." });
        return;
    }
    const { seasonId, teamId } = req.params;
    if (!mongoose.isObjectIdOrHexString(seasonId) ||
        !mongoose.isObjectIdOrHexString(teamId)) {
        res.status(400).json({ message: "Invalid season or team ID." });
        return;
    }
    const [team, player] = await Promise.all([
        Team.findOne({
            _id: teamId,
            season: seasonId,
            status: "approved",
        }).select("division manager name"),
        User.findOne({ _id: req.user.id, role: "player" }).select("+birthDate"),
    ]);
    if (!team) {
        res.status(404).json({
            message: "Approved team not found in this season.",
        });
        return;
    }
    if (player?.playingStatus === "banned" || player?.playingStatus === "suspended") {
        res.status(403).json({ message: "Your playing status prevents you from joining a team." });
        return;
    }
    if (!player?.birthDate) {
        res.status(400).json({
            message: "Save your birthdate before requesting to join a team.",
        });
        return;
    }
    const division = await Division.findOne({
        _id: team.division,
        season: seasonId,
    }).select("minAge maxAge ageCutoffDate");
    if (!division) {
        res.status(404).json({ message: "Team division not found." });
        return;
    }
    const age = ageAt(player.birthDate, division.ageCutoffDate ?? new Date());
    if ((division.minAge != null && age < division.minAge) ||
        (division.maxAge != null && age > division.maxAge)) {
        res.status(400).json({
            message: "You do not meet this division's age requirements.",
        });
        return;
    }
    const existingPlayer = await Player.exists({
        team: team._id,
        userAccount: req.user.id,
    });
    if (existingPlayer) {
        res.status(409).json({ message: "You are already on this team." });
        return;
    }
    try {
        await TeamJoinRequest.init();
        const joinRequest = await TeamJoinRequest.create({
            team: team._id,
            player: req.user.id,
        });
        res.status(201).json({ joinRequest });
        void sendTeamJoinRequestEmail(team, `${player.firstName} ${player.lastName}`)
            .catch((error) => {
            console.error("Failed to email manager for join request", joinRequest.id, error);
        });
    }
    catch (error) {
        if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
            res.status(409).json({
                message: "You already have a pending request for this team.",
            });
            return;
        }
        throw error;
    }
}
export async function listPendingTeamJoinRequests(req, res) {
    if (req.user?.role !== "user") {
        res.status(403).json({ message: "Manager access required." });
        return;
    }
    const { seasonId, teamId } = req.params;
    if (!mongoose.isObjectIdOrHexString(seasonId) ||
        !mongoose.isObjectIdOrHexString(teamId)) {
        res.status(400).json({ message: "Invalid season or team ID." });
        return;
    }
    const team = await Team.findOne({
        _id: teamId,
        season: seasonId,
        manager: req.user.id,
    }).select("_id");
    if (!team) {
        res.status(404).json({ message: "Team not found." });
        return;
    }
    const joinRequests = await TeamJoinRequest.find({
        team: team._id,
        status: "pending",
    })
        .select("player status createdAt")
        .populate("player", "firstName lastName")
        .sort({ createdAt: -1 });
    res.set("Cache-Control", "no-store").json({ joinRequests });
}
export async function reviewTeamJoinRequest(req, res) {
    if (req.user?.role !== "user") {
        res.status(403).json({ message: "Manager access required." });
        return;
    }
    const managerId = req.user.id;
    const { seasonId, teamId, requestId } = req.params;
    const status = req.body?.status;
    if (!mongoose.isObjectIdOrHexString(seasonId) ||
        !mongoose.isObjectIdOrHexString(teamId) ||
        !mongoose.isObjectIdOrHexString(requestId)) {
        res.status(400).json({ message: "Invalid season, team, or request ID." });
        return;
    }
    if (status !== "approved" && status !== "declined") {
        res.status(400).json({ message: "Choose approved or declined." });
        return;
    }
    const result = await mongoose.connection.transaction(async (session) => {
        // Serialize reviews for this team so approvals check available roster spots
        // against the latest roster.
        const team = await Team.findOneAndUpdate({ _id: teamId, season: seasonId, manager: managerId }, { $currentDate: { updatedAt: true } }, { session, timestamps: false, includeResultMetadata: false }).select("division");
        if (!team) {
            return { code: 404, body: { message: "Team not found." } };
        }
        const joinRequest = await TeamJoinRequest.findOne({
            _id: requestId,
            team: team._id,
        }).session(session);
        if (!joinRequest) {
            return { code: 404, body: { message: "Join request not found." } };
        }
        if (joinRequest.status === status) {
            return { code: 200, body: { joinRequest } };
        }
        if (joinRequest.status !== "pending") {
            return {
                code: 409,
                body: { message: "This request has already been reviewed." },
            };
        }
        if (status === "approved") {
            // Serialize roster creation with changes to the account identity.
            const account = await User.findOneAndUpdate({ _id: joinRequest.player, role: "player" }, { $currentDate: { updatedAt: true } }, { returnDocument: "after", timestamps: false })
                .select("firstName lastName +birthDate playingStatus")
                .session(session);
            if (account?.playingStatus === "banned" || account?.playingStatus === "suspended") {
                return {
                    code: 409,
                    body: { message: "This player's playing status prevents them from joining a team." },
                };
            }
            if (!account?.birthDate) {
                return {
                    code: 409,
                    body: { message: "The player needs a saved birthdate before approval." },
                };
            }
            const division = await Division.findOne({
                _id: team.division,
                season: seasonId,
            })
                .select("minAge maxAge ageCutoffDate maxPlayers")
                .session(session);
            if (!division) {
                return { code: 404, body: { message: "Team division not found." } };
            }
            const age = ageAt(account.birthDate, division.ageCutoffDate ?? new Date());
            if ((division.minAge != null && age < division.minAge) ||
                (division.maxAge != null && age > division.maxAge)) {
                return {
                    code: 409,
                    body: { message: "The player does not meet the division's age requirements." },
                };
            }
            const existingPlayer = await Player.exists({
                team: team._id,
                userAccount: account._id,
            }).session(session);
            if (existingPlayer) {
                return {
                    code: 409,
                    body: { message: "This player is already on the team." },
                };
            }
            const playerCount = await Player.countDocuments({
                team: team._id,
            }).session(session);
            if (playerCount >= division.maxPlayers) {
                return {
                    code: 409,
                    body: { message: "This team has reached the division player limit." },
                };
            }
            const rosterPlayer = new Player({
                team: team._id,
                userAccount: account._id,
                firstName: account.firstName,
                lastName: account.lastName,
                birthDate: account.birthDate,
            });
            await rosterPlayer.save({ session });
        }
        joinRequest.status = status;
        await joinRequest.save({ session });
        return { code: 200, body: { joinRequest } };
    });
    res.status(result.code).json(result.body);
}
export async function listMyPlayerTeams(req, res) {
    if (req.user?.role !== "player") {
        res.status(403).json({ message: "Player access required." });
        return;
    }
    const teamIds = await Player.distinct("team", {
        userAccount: req.user.id,
    });
    const [teams, players] = await Promise.all([
        Team.find({ _id: { $in: teamIds } })
            .select("name barangay season division manager")
            .populate("season", "name")
            .populate("division", "name playerRegistrationFeeCentavos")
            .populate("manager", "firstName lastName")
            .sort({ name: 1 })
            .lean(),
        Player.find({ team: { $in: teamIds } })
            .select("team firstName lastName jerseyNumber userAccount")
            .sort({ lastName: 1, firstName: 1 })
            .lean(),
    ]);
    res.set("Cache-Control", "no-store").json({
        teams: teams.map((team) => ({
            ...team,
            players: players
                .filter((player) => String(player.team) === String(team._id))
                .map(({ _id, firstName, lastName, jerseyNumber, userAccount }) => ({
                _id,
                firstName,
                lastName,
                jerseyNumber,
                isMe: String(userAccount) === String(req.user?.id),
            })),
        })),
    });
}
export async function updateMyJerseyNumber(req, res) {
    if (req.user?.role !== "player") {
        res.status(403).json({ message: "Player access required." });
        return;
    }
    const { teamId } = req.params;
    if (!mongoose.isObjectIdOrHexString(teamId)) {
        res.status(400).json({ message: "Invalid team ID." });
        return;
    }
    const jerseyNumber = req.body?.jerseyNumber;
    if (jerseyNumber !== null &&
        (typeof jerseyNumber !== "number" ||
            !Number.isInteger(jerseyNumber) ||
            jerseyNumber < 0 ||
            jerseyNumber > 99)) {
        res.status(400).json({ message: "Enter a whole number from 0 to 99." });
        return;
    }
    try {
        const account = await User.findById(req.user.id).select("playingStatus");
        if (!account || account.playingStatus === "suspended" || account.playingStatus === "banned") {
            res.status(403).json({ message: "You cannot edit your jersey number with your current playing status." });
            return;
        }
        const player = await Player.findOneAndUpdate({
            team: teamId,
            userAccount: req.user.id,
        }, jerseyNumber === null
            ? { $unset: { jerseyNumber: 1 } }
            : { $set: { jerseyNumber } }, { returnDocument: "after", runValidators: true }).select("jerseyNumber");
        if (!player) {
            res.status(404).json({
                message: "You cannot edit your jersey number for this team.",
            });
            return;
        }
        res.json({
            player: {
                _id: player._id,
                jerseyNumber: player.jerseyNumber ?? null,
            },
        });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ message: "Could not save your jersey number." });
    }
}
