import { Router } from "express";
import {
  createTeamJoinRequest,
  listJoinableTeams,
  listPendingTeamJoinRequests,
  reviewTeamJoinRequest,
} from "../controllers/teamJoinRequest.controller.ts";
import {
  createTeam,
  getMyTeams,
  getSeasonTeams,
  reviewTeam,
  updateTeamDetails,
} from "../controllers/team.controller.ts";
import { authenticateToken } from "../middleware/jwt.ts";
import { requireAdmin } from "../middleware/requireAdmin.ts";

import {
  listPlayers,
  updatePlayer,
  deletePlayer,
  listTeamPlayersForAdmin,
  updatePlayerStatus
} from "../controllers/player.controller.ts";

const router = Router({ mergeParams: true });

router.get(
  "/:teamId/roster",
  authenticateToken,
  requireAdmin,
  listTeamPlayersForAdmin,
);
router.get("/:teamId/players", authenticateToken, listPlayers);
router.patch(
  "/:teamId/players/:playerId",
  authenticateToken,
  updatePlayer,
);
router.delete(
  "/:teamId/players/:playerId",
  authenticateToken,
  deletePlayer,
);

router.get("/mine", authenticateToken, getMyTeams);
router.get("/joinable", authenticateToken, listJoinableTeams);
router.patch("/:teamId", authenticateToken, updateTeamDetails);

router
  .route("/")
  .post(authenticateToken, createTeam)
  .get(authenticateToken, requireAdmin, getSeasonTeams);

router.patch(
  "/:teamId/review",
  authenticateToken,
  requireAdmin,
  reviewTeam,
);

router.patch(
  "/:teamId/players/:playerId/status",
  authenticateToken,
  requireAdmin,
  updatePlayerStatus,
);

router.get(
  "/:teamId/join-requests",
  authenticateToken,
  listPendingTeamJoinRequests,
);

router.post(
  "/:teamId/join-requests",
  authenticateToken,
  createTeamJoinRequest,
);

router.patch(
  "/:teamId/join-requests/:requestId",
  authenticateToken,
  reviewTeamJoinRequest,
);

export default router;
