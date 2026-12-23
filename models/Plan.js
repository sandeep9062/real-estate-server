import mongoose from "mongoose";

const featureSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: true,
      trim: true,
    },
    included: {
      type: Boolean,
      default: true,
    },
  },
  { _id: false }
);

const planSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Plan name is required"],
      trim: true,
      minLength: 3,
      maxLength: 100,
    },

    category: {
      type: String,
      required: [true, "Plan category is required"],
      enum: ["seekers", "agents", "landlords"],
      index: true,
    },

    tag: {
      type: String,
      trim: true,
    },

    description: {
      type: String,
      trim: true,
      maxLength: 1000,
    },

    price: {
      type: Number,
      required: [true, "Plan price is required"],
      min: [0, "Price must be greater than or equal to 0"],
    },

    period: {
      type: String,
      enum: ["forever", "month", "week", "year", "day"],
      default: "month",
    },

    color: {
      type: String,
      trim: true,
      match: [/^#([0-9A-Fa-f]{3}){1,2}$/, "Invalid hex color"],
    },

    highlight: {
      type: Boolean,
      default: false,
    },

    badge: {
      type: String,
      trim: true,
      default: null,
    },

    cta: {
      type: String,
      trim: true,
    },

    features: {
      type: [featureSchema],
      default: [],
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// Indexes for efficient querying
planSchema.index({ category: 1, isActive: 1 });
planSchema.index({ isActive: 1 });
planSchema.index({ category: 1, sortOrder: -1 });

export default mongoose.model("Plan", planSchema);
