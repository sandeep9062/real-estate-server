import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import ExpertHelp, {
  LEAD_STATUSES,
  MAX_LENGTH,
  SERVICE_IDS,
} from "../models/ExpertHelp.js";
import { createNotification } from "./notificationController.js";
import User from "../models/User.js";

/** Trimmed, length-capped string, or undefined for anything empty or not text. */

const clean = (value, field) => {
  if (typeof value !== "string") return undefined;
  return value.trim().slice(0, MAX_LENGTH[field]).trim() || undefined;
};

/**
 * Returns 10 digits for Indian mobiles, E.164 for other countries,
 * or null if the number is invalid.
 */
const normalizePhone = (value) => {
  if (typeof value !== "string") return null;
  const phone = value.replace(/[\s()-]/g, "");
  const indian = phone.match(/^(?:\+91)?([6-9]\d{9})$/);
  if (indian) return indian[1];
  return /^\+(?!91)[1-9]\d{6,14}$/.test(phone) ? phone : null;
};

const badRequest = (res, message) =>
  res.status(400).json({ success: false, message });

/**
 * @desc    Create an expert help service request
 * @route   POST /api/expert-help
 * @access  Public
 */
export const createExpertHelp = asyncHandler(async (req, res) => {
  const body = req.body || {};

  const fullName = clean(body.fullName, "fullName");
  if (!fullName || fullName.length < 2) {
    return badRequest(res, "Please enter your name");
  }

  const phone = normalizePhone(body.phone);
  if (!phone) {
    return badRequest(res, "Enter a valid mobile number");
  }

  const city = clean(body.city, "city");
  if (!city) {
    return badRequest(res, "Please select a city");
  }

  const services = Array.isArray(body.services)
    ? [...new Set(body.services)]
    : [];
  if (services.length === 0) {
    return badRequest(res, "Pick at least one service");
  }
  if (!services.every((s) => SERVICE_IDS.includes(s))) {
    return badRequest(res, "One of the selected services is not available");
  }

  // Strict check: strings such as "false" must not count as consent
  if (body.consentGiven !== true) {
    return badRequest(res, "Please agree to be contacted");
  }

  // Fields are listed one by one so clients cannot set `status` or timestamps.
  // Anything left undefined falls back to the schema default.
  const lead = await ExpertHelp.create({
    leadType: clean(body.leadType, "leadType"),
    fullName,
    phone,
    city,
    location: clean(body.location, "location") || city,
    propertyType: clean(body.propertyType, "propertyType"),
    type: clean(body.type, "type"),
    size: clean(body.size, "size"),
    bedrooms: clean(String(body.bedrooms ?? ""), "bedrooms"),
    budget: clean(body.budget, "budget"),
    timeline: clean(body.timeline, "timeline"),
    message: clean(body.message, "message"),
    services,
    context: clean(body.context, "context"),
    source: clean(body.source, "source"),
    consentGiven: true,
  });

  // Notify admins of the new lead (best-effort — never fail lead creation on this)
  try {
    const adminUsers = await User.find({ role: "admin" });
    for (const admin of adminUsers) {
      await createNotification({
        userId: admin._id,
        title: "New Expert Help Request",
        message: `${fullName} (${phone}) requested expert help in ${city} for ${services.join(", ")}.`,
        type: "info",
        category: "expert-help",
        priority: "medium",
        metadata: {
          leadId: lead._id,
          fullName,
          phone,
          city,
          services,
          status: lead.status,
        },
        actionUrl: "/dashboard/expert-help",
      });
    }
  } catch (notificationError) {
    console.error("Error creating expert help notification:", notificationError);
  }

  // Public endpoint: return only the reference id, not the stored personal data
  res.status(201).json({
    success: true,
    message: "Expert help request submitted successfully",
    data: { id: lead._id },
  });
});

const notFound = (res) =>
  res.status(404).json({ success: false, message: "Request not found" });

/**
 * @desc    List all expert help requests, newest first
 * @route   GET /api/expert-help
 * @access  Admin
 */
export const getAllExpertHelp = asyncHandler(async (req, res) => {
  const leads = await ExpertHelp.find().sort({ createdAt: -1 }).lean();
  res.json({ success: true, count: leads.length, data: leads });
});

/**
 * @desc    Change the status of a request
 * @route   PATCH /api/expert-help/:id/status
 * @access  Admin
 */
export const updateExpertHelpStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const status = req.body?.status;

  if (!mongoose.isValidObjectId(id)) return notFound(res);
  if (!LEAD_STATUSES.includes(status)) {
    return badRequest(res, "Invalid status");
  }

  const existing = await ExpertHelp.findById(id);
  if (!existing) return notFound(res);
  const oldStatus = existing.status;

  const lead = await ExpertHelp.findByIdAndUpdate(
    id,
    { status },
    { returnDocument: "after", runValidators: true },
  );
  if (!lead) return notFound(res);

  // Notify admins of the status change (best-effort — never fail the update on this)
  if (oldStatus !== status) {
    try {
      const adminUsers = await User.find({ role: "admin" });
      for (const admin of adminUsers) {
        await createNotification({
          userId: admin._id,
          title: "Expert Help Request Status Updated",
          message: `Lead "${lead.fullName}" (${lead.city}) status changed from ${oldStatus} to ${status}.`,
          type: status === "completed" ? "success" : status === "lost" ? "warning" : "info",
          category: "expert-help",
          priority: "medium",
          metadata: {
            leadId: lead._id,
            oldStatus,
            newStatus: status,
          },
          actionUrl: `/dashboard/expert-help/${lead._id}`,
        });
      }
    } catch (notificationError) {
      console.error("Error creating expert help status notification:", notificationError);
    }
  }

  res.json({ success: true, message: "Status updated", data: lead });
});

/**
 * @desc    Delete a request
 * @route   DELETE /api/expert-help/:id
 * @access  Admin
 */
export const deleteExpertHelp = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) return notFound(res);

  const lead = await ExpertHelp.findByIdAndDelete(id);
  if (!lead) return notFound(res);

  res.json({ success: true, message: "Request deleted" });
});
