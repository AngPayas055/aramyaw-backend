import User from "../models/User.js";
import { sendCommonEmail } from "./email.js";
const htmlEntities = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};
function escapeHtml(value) {
    return value.replace(/[&<>"']/g, (character) => htmlEntities[character]);
}
export async function sendTeamJoinRequestEmail(team, playerName) {
    const manager = await User.findOne({
        _id: team.manager,
        role: "user",
        isActive: { $ne: false },
    }).select("email").lean();
    if (!manager?.email)
        return;
    const frontendUrl = process.env.FRONTEND_URL;
    if (!frontendUrl)
        throw new Error("FRONTEND_URL is not configured.");
    const reviewUrl = new URL(`/manager/teams/${team._id}`, frontendUrl);
    await sendCommonEmail([manager.email], "New player join request pending review", `<p>${escapeHtml(playerName)} requested to join ${escapeHtml(team.name)}.</p>
    <p><a href="${escapeHtml(reviewUrl.href)}">Review join requests</a></p>`);
}
export async function sendTeamRegistrationEmail(team, details) {
    const admins = await User.find({ role: "admin", isActive: { $ne: false } })
        .select("email")
        .lean();
    if (admins.length === 0)
        return;
    const frontendUrl = process.env.FRONTEND_URL;
    if (!frontendUrl)
        throw new Error("FRONTEND_URL is not configured.");
    const reviewUrl = new URL("/admin/teams", frontendUrl);
    reviewUrl.searchParams.set("seasonId", team.season.toString());
    reviewUrl.searchParams.set("teamId", String(team._id));
    await sendCommonEmail(admins.map(({ email }) => email), "New team registration pending review", `<p>A manager submitted a team registration for review.</p>
    <ul>
      <li>Team: ${escapeHtml(team.name)}</li>
      <li>Manager: ${escapeHtml(details.manager)}</li>
      <li>League: ${escapeHtml(details.league)}</li>
      <li>Division: ${escapeHtml(details.division)}</li>
    </ul>
    <p><a href="${escapeHtml(reviewUrl.href)}">Review team registration</a></p>`);
}
