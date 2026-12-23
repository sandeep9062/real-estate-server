import express from "express";
import rateLimit from "express-rate-limit";
import { ipKeyGenerator } from "express-rate-limit";
import { chat, getChatLeads, deleteChatLead } from "../controllers/chatController.js";
import {
  optionalAuth,
  requireAuth,
  requireRole,
} from "../middlewares/authMiddleware.js";

const router = express.Router();

/**
 * Rate limit for /api/chat.
 * Logged-in users are limited by user ID; guests by IP.
 * trust proxy is set at app level, so req.ip is the real client IP.
 */
const chatLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // 30 requests per window per key
  keyGenerator: (req) => {
    if (req.user && req.user._id) return `user:${req.user._id}`;
    return ipKeyGenerator(req);
  },
  message: {
    success: false,
    message: "Too many chat messages. Please try again later.",
    code: "RATE_LIMITED",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * POST /api/chat
 * Guests may chat (optionalAuth). X-User-Id is sent from the verified
 * session only, never from the request body.
 */
router.post("/", optionalAuth, chatLimiter, chat);

/**
 * GET /api/chatleads
 * Admin only: list guest chat leads.
 */
router.get(
  "/chatleads",
  requireAuth,
  requireRole("admin"),
  getChatLeads,
);

/**
 * DELETE /api/chatleads/:id
 * Admin only: delete a chat lead.
 */
router.delete(
  "/chatleads/:id",
  requireAuth,
  requireRole("admin"),
  deleteChatLead,
);

export default router;