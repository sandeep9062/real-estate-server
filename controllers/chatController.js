import axios from "axios";
import ChatLead from "../models/ChatLead.js";

/**
 * POST /api/chat
 * Browser -> Express -> Ask Bulbul AI service.
 *
 * Guests may chat (no requireAuth). When a valid login session exists,
 * X-User-Id is sent from req.user (the verified cookie session) — never
 * from the request body. Rate limited per IP (guests) and per user id
 * (logged-in). Forwards to ASK_BULBUL_URL with X-Bulbul-Key.
 */
export const chat = async (req, res) => {
  const { message, session_id } = req.body || {};

  // --- Validation ---
  if (!message || typeof message !== "string" || message.trim().length === 0) {
    return res.status(400).json({
      success: false,
      message: "Message is required",
      code: "MISSING_MESSAGE",
    });
  }
  if (message.trim().length > 1000) {
    return res.status(400).json({
      success: false,
      message: "Message too long (max 1000 characters)",
      code: "MESSAGE_TOO_LONG",
    });
  }

  const askBulbulUrl = process.env.ASK_BULBUL_URL;
  const bulbulApiKey = process.env.BULBUL_API_KEY;

  if (!askBulbulUrl || !bulbulApiKey) {
    console.error("Ask Bulbul not configured: ASK_BULBUL_URL / BULBUL_API_KEY");
    return res.status(503).json({
      success: false,
      message: "Chat service is not configured",
      code: "SERVICE_NOT_CONFIGURED",
    });
  }

  // --- Identify user from verified session only ---
  // optionalAuth (applied in the route) attaches req.user when a valid cookie
  // session exists. We never trust X-User-Id from the request body.
  let userId = null;
  if (req.user && req.user._id) {
    userId = String(req.user._id);
  }

  // --- Forward to Ask Bulbul ---
  const headers = {
    "Content-Type": "application/json",
    "X-Bulbul-Key": bulbulApiKey,
  };
  if (userId) {
    headers["X-User-Id"] = userId;
  }

  try {
    const response = await axios.post(
      `${askBulbulUrl.replace(/\/+$/, "")}/chat`,
      { message: message.trim(), session_id },
      { headers, timeout: 30000 },
    );

    const data = response.data || {};

    // If a logged-in user requested a visit and ask-bulbul created a booking,
    // the visit reference is returned in data.listings or data.reference.
    // No extra side effects here: ask-bulbul already wrote the booking/chatlead.

    return res.json({
      success: true,
      session_id: data.session_id || session_id || null,
      reply: data.reply || "",
      listings: data.listings || [],
    });
  } catch (error) {
    if (error.code === "ECONNABORTED" || error.message.includes("timeout")) {
      console.error("Ask Bulbul timeout:", error.message);
      return res.status(504).json({
        success: false,
        message: "The assistant took too long to respond. Please try again.",
        code: "UPSTREAM_TIMEOUT",
      });
    }
    if (error.response) {
      const status = error.response.status;
      const body = error.response.data || {};
      console.error(
        `Ask Bulbul upstream error ${status}:`,
        body.message || body.error || error.message,
      );
      return res.status(status === 401 ? 503 : status).json({
        success: false,
        message:
          status === 401
            ? "Chat service authentication failed"
            : body.message || "The assistant is unavailable. Please try again.",
        code: body.code || "UPSTREAM_ERROR",
      });
    }
    console.error("Ask Bulbul request failed:", error.message);
    return res.status(503).json({
      success: false,
      message: "The assistant is unavailable. Please try again.",
      code: "UPSTREAM_ERROR",
    });
  }
};

/**
 * DELETE /api/chatleads/:id
 * Admin only: delete a chat lead by id.
 */
export const deleteChatLead = async (req, res) => {
  try {
    const deleted = await ChatLead.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Chat lead not found" });
    }
    return res.json({ success: true, message: "Chat lead deleted" });
  } catch (error) {
    console.error("Error deleting chat lead:", error.message);
    return res.status(500).json({ message: "Server Error" });
  }
};

/**
 * GET /api/chatleads
 * List guest chat leads for the admin panel. Admin access only.
 */
export const getChatLeads = async (req, res) => {
  try {
    const { page = 1, limit = 50, status } = req.query;
    const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    const filter = {};
    if (status) filter.status = status;

    const [leads, total] = await Promise.all([
      ChatLead.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .lean(),
      ChatLead.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      leads,
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.ceil(total / parseInt(limit, 10)),
      },
    });
  } catch (error) {
    console.error("Error fetching chat leads:", error.message);
    return res.status(500).json({ message: "Server Error" });
  }
};