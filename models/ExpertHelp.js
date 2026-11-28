import mongoose from "mongoose";

// Keep in sync with SERVICES in ExpertHelpModal.tsx
export const SERVICE_IDS = [
  "search",
  "negotiation",
  "verification",
  "legal",
  "packers",
  "furniture",
];

export const LEAD_STATUSES = ["new", "contacted", "completed", "lost"];

// Single source of truth for length limits (the controller reads these too)
export const MAX_LENGTH = {
  leadType: 30,
  fullName: 80,
  phone: 16,
  city: 60,
  location: 120,
  propertyType: 40,
  type: 40,
  size: 50,
  bedrooms: 20,
  budget: 100,
  timeline: 40,
  message: 2000,
  context: 1000,
  source: 300,
};

const text = (field, options = {}) => ({
  type: String,
  trim: true,
  maxlength: MAX_LENGTH[field],
  ...options,
});

const expertHelpSchema = new mongoose.Schema(
  {
    leadType: text("leadType", { default: "services" }),
    fullName: text("fullName", { required: true, minlength: 2 }),
    // 10 digits for Indian numbers, E.164 (+...) for all others
    phone: text("phone", { required: true }),
    city: text("city", { required: true }),
    location: text("location"),
    propertyType: text("propertyType", { default: "Residential" }),
    type: text("type", { default: "Residential" }),
    size: text("size"),
    bedrooms: text("bedrooms"),
    budget: text("budget", { default: "Not specified" }),
    timeline: text("timeline", { default: "ASAP" }),
    message: text("message"),
    services: {
      type: [{ type: String, enum: SERVICE_IDS }],
      validate: {
        validator: (v) => v.length > 0,
        message: "Pick at least one service",
      },
    },
    context: text("context"),
    source: text("source"),
    consentGiven: { type: Boolean, required: true, default: false },
    status: { type: String, enum: LEAD_STATUSES, default: "new" },
  },
  { timestamps: true },
);

// Indexes for admin dashboard queries
expertHelpSchema.index({ createdAt: -1 });
expertHelpSchema.index({ status: 1, createdAt: -1 });
expertHelpSchema.index({ city: 1 });
expertHelpSchema.index({ phone: 1, createdAt: -1 });

// Reuse the compiled model if this file is evaluated twice (hot reload, tests)
const ExpertHelp =
  mongoose.models.ExpertHelp || mongoose.model("ExpertHelp", expertHelpSchema);

export default ExpertHelp;
