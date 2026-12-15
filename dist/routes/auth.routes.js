import { Router } from "express";
import { listMyPlayerTeams, updateMyJerseyNumber } from "../controllers/teamJoinRequest.controller.js";
import { forgotPassword, login, register, resetPassword, sendSignupCode, } from "../controllers/auth.controller.js";
import { managerProfile, playerProfile } from "../controllers/playerProfile.controller.js";
import { authenticateToken } from "../middleware/jwt.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { listReceipts, recordReceipt } from "../controllers/teamReceipt.controller.js";
import { getMyPlayerPayment, submitPlayerPayment, } from "../controllers/playerPayment.controller.js";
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
router.patch("/player-teams/:teamId/jersey-number", authenticateToken, updateMyJerseyNumber);
router.route("/teams/:teamId/receipts")
    .get(authenticateToken, listReceipts)
    .post(authenticateToken, requireAdmin, recordReceipt);
export default router;
