import Season, {} from "../models/Season.js";
import Team from "../models/Team.js";
import Player from "../models/Player.js";
import User from "../models/User.js";
export async function listUserAccounts(req, res) {
    const page = Number(req.query.page ?? 1);
    const search = req.query.search ?? "";
    const pageSize = 10;
    if (!Number.isSafeInteger(page) ||
        page < 1 ||
        page > Math.floor(Number.MAX_SAFE_INTEGER / pageSize) ||
        typeof search !== "string" ||
        search.length > 100) {
        res.status(400).json({ message: "Invalid user account filters." });
        return;
    }
    const query = search.trim();
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const filter = {
        role: "user",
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
                .select("firstName lastName email contactNumber isActive createdAt")
                .sort({ createdAt: -1, _id: -1 })
                .skip((page - 1) * pageSize)
                .limit(pageSize)
                .lean(),
            User.countDocuments(filter),
        ]);
        const teams = await Team.find({ manager: { $in: accounts.map(({ _id }) => _id) } })
            .select("manager name season division status")
            .sort({ createdAt: -1, _id: -1 })
            .populate([
            { path: "season", select: "name" },
            { path: "division", select: "name" },
        ])
            .lean();
        const teamsByManager = new Map();
        for (const team of teams) {
            const managerId = String(team.manager);
            const managedTeams = teamsByManager.get(managerId) ?? [];
            managedTeams.push({
                _id: String(team._id),
                name: team.name,
                season: team.season?.name ?? null,
                division: team.division?.name ?? null,
                status: team.status,
            });
            teamsByManager.set(managerId, managedTeams);
        }
        res.set("Cache-Control", "no-store").json({
            total,
            accounts: accounts.map((account) => ({
                ...account,
                isActive: account.isActive ?? true,
                teams: teamsByManager.get(String(account._id)) ?? [],
            })),
        });
    }
    catch (error) {
        console.error("Admin user accounts error:", error);
        res.status(500).json({ message: "Could not load user accounts." });
    }
}
const activeStatuses = [
    "registration_open",
    "registration_closed",
    "ongoing",
];
export async function getAdminDashboard(_req, res) {
    try {
        const [activeSeasonsCount, registeredTeams, players, pendingRegistrations, recentTeams, activeSeasons,] = await Promise.all([
            Season.countDocuments({
                status: { $in: activeStatuses },
            }),
            Team.countDocuments({ status: "approved" }),
            Player.countDocuments(),
            Team.countDocuments({ status: "pending" }),
            Team.find()
                .sort({ createdAt: -1, _id: -1 })
                .limit(8)
                .populate("season", "name status")
                .populate("division", "name")
                .populate("manager", "firstName lastName email contactNumber")
                .lean(),
            Season.find({
                status: { $in: activeStatuses },
            })
                .sort({ startDate: 1, _id: 1 })
                .limit(5)
                .lean(),
        ]);
        res.json({
            stats: {
                activeSeasons: activeSeasonsCount,
                registeredTeams,
                players,
                pendingRegistrations,
            },
            recentTeams,
            activeSeasons,
        });
    }
    catch (error) {
        console.error("Admin dashboard error:", error);
        res.status(500).json({
            message: "Failed to load the admin dashboard.",
        });
    }
}
