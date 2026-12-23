import dotenv from "dotenv";
dotenv.config();

import connectDB from "../config/db.js";
import Plan from "../models/Plan.js";

const plans = [
  // ---------------------------------------------------------------
  // Seekers
  // ---------------------------------------------------------------
  {
    name: "Free Seeker",
    category: "seekers",
    tag: "Students & Job Seekers",
    description:
      "Perfect for students, freshers, and employees relocating to Tricity.",
    price: 0,
    period: "forever",
    color: "#4161df",
    highlight: false,
    badge: null,
    cta: "Start for Free",
    sortOrder: 1,
    features: [
      { text: "Unlimited property search", included: true },
      { text: "AI-powered smart search", included: true },
      { text: "Save up to 5 properties", included: true },
      { text: "View agent contact details", included: true },
      { text: "Download property brochures", included: true },
      { text: "Post 1 requirement", included: true },
      { text: "Email alerts for new listings", included: false },
      { text: "Priority support", included: false },
      { text: "Properties listed by direct landowners", included: false },
      { text: "Zero brokerage properties only", included: false },
    ],
  },
  {
    name: "Pro Seeker",
    category: "seekers",
    tag: "Serious Buyers & Tenants",
    description:
      "For serious buyers and tenants who want the best properties first.",
    price: 299,
    period: "month",
    color: "#4161df",
    highlight: true,
    badge: "Most Popular",
    cta: "Get Pro Access",
    sortOrder: 2,
    features: [
      { text: "Everything in Free", included: true },
      { text: "Unlimited saved properties", included: true },
      { text: "Instant WhatsApp alerts", included: true },
      { text: "Priority listing visibility", included: true },
      { text: "Post unlimited requirements", included: true },
      { text: "AI property comparison tool", included: true },
      { text: "Early access to new listings", included: true },
      { text: "Direct landlord contact — no agent middleman", included: true },
      { text: "Zero brokerage properties only", included: true },
      { text: "WhatsApp directly to property owner", included: true },
      { text: "Priority support", included: true },
      {
        text: "Filter 'Flat Ready' 48-Hour Guaranteed Move-In Listings",
        included: true,
      },
      {
        text: "Instant WhatsApp Notification Alerts for Price Drops",
        included: true,
      },
    ],
  },
  // ---------------------------------------------------------------
  // Agents
  // ---------------------------------------------------------------
  {
    name: "Starter Agent",
    category: "agents",
    tag: "New Agents",
    description: "Get started and prove the platform works for your business.",
    price: 0,
    period: "forever",
    color: "#059669",
    highlight: false,
    badge: null,
    cta: "List for Free",
    sortOrder: 1,
    features: [
      { text: "List up to 5 properties", included: true },
      { text: "Basic listing page", included: true },
      { text: "PDF brochure generation", included: true },
      { text: "Direct WhatsApp leads", included: true },
      { text: "Agent profile page", included: false },
      { text: "Featured in search results", included: false },
      { text: "Lead analytics dashboard", included: false },
      { text: "Social media auto-post", included: false },
    ],
  },
  {
    name: "Pro Agent",
    category: "agents",
    tag: "Active Agents",
    description: "For agents serious about growing their client base in Tricity.",
    price: 1499,
    period: "month",
    color: "#059669",
    highlight: false,
    badge: null,
    cta: "Grow My Business",
    sortOrder: 2,
    features: [
      { text: "List up to 50 property listings", included: true },
      { text: "Featured in search results", included: true },
      { text: "Professional agent profile", included: true },
      { text: "PDF brochure for every listing", included: true },
      { text: "Lead analytics dashboard", included: true },
      { text: "View count per listing", included: true },
      { text: "Priority listing placement", included: true },
      { text: "Dedicated support", included: true },
    ],
  },
  {
    name: "Power Agent",
    category: "agents",
    tag: "Top Performers",
    description:
      "Maximum visibility and automated marketing engine for top performers.",
    price: 3499,
    period: "month",
    color: "#059669",
    highlight: true,
    badge: "Best Value",
    cta: "Become Top Agent",
    sortOrder: 3,
    features: [
      { text: "Unlimited property listings", included: true },
      { text: "Top of search results & high visibility", included: true },
      {
        text: "Social media auto-posting (Meta & LinkedIn)",
        included: true,
      },
      { text: "AI-generated listing descriptions", included: true },
      { text: "Hot lead scoring & immediate alerts", included: true },
      {
        text: "Direct Routing of High-Intent Yield Investors & NRI Leads",
        included: true,
      },
      {
        text: "Priority Placement in Mega-Project (Trident Hills/Omaxe) Landing Pages",
        included: true,
      },
      { text: "Verified Agent trust badge", included: true },
      { text: "Monthly performance report", included: true },
      { text: "1-on-1 growth consultation", included: true },
    ],
  },

  // ---------------------------------------------------------------
  // Landlords
  // ---------------------------------------------------------------
  {
    name: "Free Landlord",
    category: "landlords",
    tag: "Individual Owners",
    description:
      "List your property and find genuine tenants or buyers directly.",
    price: 0,
    period: "forever",
    color: "#d97706",
    highlight: false,
    badge: null,
    cta: "List My Property",
    sortOrder: 1,
    features: [
      { text: "List up to 3 properties", included: true },
      { text: "Direct tenant/buyer contact", included: true },
      { text: "PDF brochure download", included: true },
      { text: "Basic listing page", included: true },
      { text: "Featured placement", included: false },
      { text: "Tenant screening tools", included: false },
      { text: "Rent agreement builder", included: false },
      { text: "Analytics dashboard", included: false },
    ],
  },
  {
    name: "Pro Landlord",
    category: "landlords",
    tag: "Multiple Property Owners",
    description:
      "For landlords with multiple properties who want fast, genuine leads.",
    price: 599,
    period: "month",
    color: "#d97706",
    highlight: true,
    badge: "Best Value",
    cta: "Manage My Properties",
    sortOrder: 2,
    features: [
      { text: "Unlimited property listings", included: true },
      { text: "Featured in search results", included: true },
      { text: "PDF brochure generation", included: true },
      { text: "Verified Landlord badge", included: true },
      { text: "Lead analytics & view counts", included: true },
      { text: "Rent agreement builder access", included: true },
      { text: "WhatsApp lead alerts", included: true },
      {
        text: "Zero-Call Privacy Shield (Force WhatsApp Seeker Screening)",
        included: true,
      },
      {
        text: "Automated Monthly Rent Tracker Ledger & WhatsApp Reminders",
        included: true,
      },
      {
        text: "One-Click Standard Digital Lease Agreement Framework",
        included: true,
      },
      { text: "Priority support", included: true },
    ],
  },
];

const seedPlans = async () => {
  try {
    await connectDB();

    // Clear existing plans so the DB exactly mirrors pricing/page.tsx
    const deleted = await Plan.deleteMany({});
    console.log(`🗑️  Cleared ${deleted.deletedCount} existing plan(s)`);

    const inserted = await Plan.insertMany(plans, { ordered: true });
    console.log(`✅ Seeded ${inserted.length} plan(s):`);
    inserted.forEach((p) => {
      console.log(
        `   • [${p.category}] ${p.name} — ₹${p.price} / ${p.period} ${
          p.highlight ? "(highlighted)" : ""
        }`
      );
    });

    const counts = await Promise.all(
      ["seekers", "agents", "landlords"].map((cat) =>
        Plan.countDocuments({ category: cat })
      )
    );
    console.log(
      `📊 Totals → seekers: ${counts[0]}, agents: ${counts[1]}, landlords: ${counts[2]}`
    );

    process.exit(0);
  } catch (error) {
    console.error("❌ Seed failed:", error.message);
    process.exit(1);
  }
};

seedPlans();

