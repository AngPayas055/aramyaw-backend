import { Router } from "express";
import { listMyPlayerTeams, updateMyJerseyNumber } from "../controllers/teamJoinRequest.controller.ts";
import {
  forgotPassword,
  login,
  register,
  resetPassword,
  sendSignupCode,
} from "../controllers/auth.controller.ts";
import { managerProfile, playerProfile } from "../controllers/playerProfile.controller.ts";
import { authenticateToken } from "../middleware/jwt.ts";
import { requireAdmin } from "../middleware/requireAdmin.ts";
import { listReceipts, recordReceipt } from "../controllers/teamReceipt.controller.ts";
import {
  getMyPlayerPayment,
  submitPlayerPayment,
} from "../controllers/playerPayment.controller.ts";

const router = Router();

router.post("/register/send-code", sendSignupCode);
router.post("/register", register);
router.post("/login", login);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

router.get("/player-profile", authenticateToken, playerProfile);
router.patch("/player-profile", authenticateToken, playerProfile);
router.get("/manager-profile", authenticateToken, managerProfile);
router.patch("/manager-profile", authenticateToken, managerProfile);
router.get("/player-teams", authenticateToken, listMyPlayerTeams);

router
  .route("/player-teams/:teamId/payments")
  .get(authenticateToken, getMyPlayerPayment)
  .post(authenticateToken, submitPlayerPayment);

router.patch(
  "/player-teams/:teamId/jersey-number",
  authenticateToken,
  updateMyJerseyNumber,
);
router.route("/teams/:teamId/receipts")
  .get(authenticateToken, listReceipts)
  .post(authenticateToken, requireAdmin, recordReceipt);
export default router;
