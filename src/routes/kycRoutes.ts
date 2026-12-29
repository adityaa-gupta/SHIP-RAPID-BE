import { Router } from "express";
import { requireAuth, requireRole, requireAdminPanel, requirePermission } from "../middlewares/authMiddleware";
import { kycUploadMiddleware } from "../middlewares/uploadMiddleware";
import { ROLES } from "../constants/roles";
import {
  submitKyc,
  saveKycDraft,
  getMyKyc,
  listKyc,
  getKycById,
  getKycByClientId,
  reviewKyc,
} from "../controllers/kycController";

const router = Router();

// End-client routes
router.post(
  "/submit",
  requireAuth,
  requireRole(ROLES.END_CLIENT),
  kycUploadMiddleware,
  submitKyc,
);
router.post(
  "/save-draft",
  requireAuth,
  requireRole(ROLES.END_CLIENT),
  kycUploadMiddleware,
  saveKycDraft,
);
router.get("/me", requireAuth, requireRole(ROLES.END_CLIENT), getMyKyc);

// Admin routes
router.get("/", requireAuth, requireAdminPanel, requirePermission("kyc.view"), listKyc);
router.get("/by-client/:clientId", requireAuth, requireAdminPanel, requirePermission("kyc.view"), getKycByClientId);
router.get("/:id", requireAuth, requireAdminPanel, requirePermission("kyc.view"), getKycById);
router.patch("/:id/review", requireAuth, requireAdminPanel, requirePermission("kyc.review"), reviewKyc);

export default router;
