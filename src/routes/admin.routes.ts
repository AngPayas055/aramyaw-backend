import { Router } from "express";
import {
  editPlayerAccount,
  listPlayerAccounts,
  verifyPlayerAccount,
} from "../controllers/adminPlayerAccount.controller.ts";
import { getAdminDashboard, listUserAccounts } from "../controllers/admin.controller.ts";
import { deletePlayerAsAdmin, sendPlayerDeletionCode } from "../controllers/adminPlayerDeletion.controller.ts";
import { authenticateToken } from "../middleware/jwt.ts";
import { requireAdmin } from "../middleware/requireAdmin.ts";
import { getAdminPayments } from "../controllers/admin-payment.controller.ts";
import {
  listPendingPlayerPayments,
  reviewPlayerPayment,
} from "../controllers/adminPlayerPayment.controller.ts";

const router = Router();

router.get("/users", authenticateToken, requireAdmin, listUserAccounts);

router.get(
  "/dashboard",
  authenticateToken,
  requireAdmin,
  getAdminDashboard,
);

router.get(
  "/payments",
  authenticateToken,
  requireAdmin,
  getAdminPayments,
);

router.get(
  "/player-payments",
  authenticateToken,
  requireAdmin,
  listPendingPlayerPayments,
);

router.patch(
  "/player-payments/:paymentId/review",
  authenticateToken,
  requireAdmin,
  reviewPlayerPayment,
);

router.get(
  "/player-accounts",
  authenticateToken,
  requireAdmin,
  listPlayerAccounts,
);

router.patch(
  "/player-accounts/:accountId/verify",
  authenticateToken,
  requireAdmin,
  verifyPlayerAccount,
);

router.patch(
  "/player-accounts/:accountId",
  authenticateToken,
  requireAdmin,
  editPlayerAccount,
);

router.post("/player-deletions/:kind/:id/code", authenticateToken, requireAdmin, sendPlayerDeletionCode);
router.delete("/player-deletions/:kind/:id", authenticateToken, requireAdmin, deletePlayerAsAdmin);

export default router;
