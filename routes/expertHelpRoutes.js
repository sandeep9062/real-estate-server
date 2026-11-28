import express from "express";
import rateLimit from "express-rate-limit";
import {
  createExpertHelp,
  deleteExpertHelp,
  getAllExpertHelp,
  updateExpertHelpStatus,
} from "../controllers/expertHelpController.js";
// Change this line to match your own auth middleware file and export names
import { checkAdmin, protect } from "../middlewares/authMiddleware.js";

const router = express.Router();

// Slows down spam on the public form. Counted per IP address.
const submitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests. Please try again in a few minutes.",
  },
});

// Public endpoint — no auth required (visitors can request expert help)
router.post("/", submitLimiter, createExpertHelp);

// Admin only — these expose and change customers' personal details
router.get("/", protect, checkAdmin, getAllExpertHelp);
router.patch("/:id/status", protect, checkAdmin, updateExpertHelpStatus);
router.delete("/:id", protect, checkAdmin, deleteExpertHelp);

export default router;
