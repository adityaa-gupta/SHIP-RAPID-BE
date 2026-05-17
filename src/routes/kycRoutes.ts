import { Router } from "express";
import { requireAuth, requireRole } from "../middlewares/authMiddleware";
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
router.get("/", requireAuth, requireRole(ROLES.ADMIN), listKyc);
router.get("/by-client/:clientId", requireAuth, requireRole(ROLES.ADMIN), getKycByClientId);
router.get("/:id", requireAuth, requireRole(ROLES.ADMIN), getKycById);
router.patch("/:id/review", requireAuth, requireRole(ROLES.ADMIN), reviewKyc);

export default router;
