import "./config/env.js";

import express from "express";
import cors from "cors";
import connectDB from "./config/db.js";
import cookieParser from "cookie-parser";
import cron from "node-cron";
import PingLog from "./models/PingLog.js";
import Property from "./models/Property.js";
import { processSavedSearchAlerts } from "./utils/processSavedSearchAlerts.js";
import { webhook } from "./controllers/paymentController.js";
import authRoutes from "./auth/auth.routes.js";
import authLegacyRoutes from "./routes/authRoutes.js";
import siteSettingsRoutes from "./routes/siteSettingsRoutes.js";
import websiteImageRoutes from "./routes/websiteImageRoutes.js";
import propertyRoutes from "./routes/propertyRoutes.js";
import enquiryRoutes from "./routes/enquiryRoute.js";
import userRoutes from "./routes/userRoutes.js";
import contactRoutes from "./routes/contactRoutes.js";
import bookingRoutes from "./routes/bookingRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import chatbotRouter from "./routes/chatbotRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import subscriptionRouter from "./routes/subscription.routes.js";
import workflowRouter from "./routes/workflow.routes.js";
import savedSearchRoutes from "./routes/savedSearchRoutes.js";
import visitReviewRoutes from "./routes/visitReviewRoutes.js";
import developerRoutes from "./routes/developerRoutes.js";
import projectRoutes from "./routes/projectRoutes.js";
import journalRoutes from "./routes/journalRoutes.js";
import agentRoutes from "./routes/agentRoutes.js";
import landlordRoutes from "./routes/landlordRoutes.js";
import roommateRoutes from "./routes/roommateRoutes.js";
import leadRoutes from "./routes/leadRoutes.js";
import expertHelpRoutes from "./routes/expertHelpRoutes.js";
import planRoutes from "./routes/planRoutes.js";
import adminPropertyRoutes from "./routes/adminPropertyRoutes.js";

//import migrationRoutes from "./routes/migration.js";

// ==========================================
connectDB();

const app = express();

const PORT = process.env.PORT || 9000;
const PDF_SERVICE_URL =
  process.env.PDF_SERVICE_URL || "https://real-estate-pdf-service.onrender.com";
const isProduction = process.env.NODE_ENV === "production";

// Trust first proxy (Render uses a proxy layer)
app.set("trust proxy", 1);

// Razorpay webhook needs the raw body, so it must come BEFORE express.json()
app.post(
  "/api/v1/payment/webhook",
  express.raw({ type: "application/json" }),
  webhook,
);

// ==========================================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

const allowedOrigins = [
  // Web frontends
  "http://localhost:3000",
  "http://localhost:3001",
  "https://dashboard.propertybulbul.com",
  "https://www.propertybulbul.com",
  "https://propertybulbul.com",
  "https://propertybulbul.vercel.app",
  // Flutter mobile app origins (for API calls from mobile)
  "http://localhost:9000", // iOS simulator / web
  "http://10.0.2.2:9000", // Android emulator
  // Flutter web development ports
  "http://localhost:53105",
  // From environment variables
  process.env.FRONTEND_URL,
  process.env.SERVER_URL,
].filter(Boolean);

const isLocalOrigin = (origin) =>
  origin.startsWith("http://localhost:") ||
  origin.startsWith("http://127.0.0.1:");

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        allowedOrigins.includes(origin) ||
        (!isProduction && isLocalOrigin(origin))
      ) {
        return callback(null, true);
      }
      const error = new Error("Not allowed by CORS");
      error.status = 403;
      callback(error);
    },
    credentials: true,
  }),
);

app.use("/uploads", express.static("uploads"));

app.get("/", (req, res) => {
  res.send(`Server is running on PORT: ${PORT}`);
});

// Ping endpoint for health check and keep-alive
app.get("/api/ping", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Pong! Server is awake",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// API routes
app.use("/api/users", userRoutes);
app.use("/api/v1/website-images", websiteImageRoutes);
app.use("/api/v1/site-settings", siteSettingsRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/auth", authLegacyRoutes); // forgot/reset password, profile, change-password
app.use("/api/v1/enquiry", enquiryRoutes);
app.use("/api/properties", propertyRoutes);
app.use("/api/admin/properties", adminPropertyRoutes);
app.use("/api/saved-searches", savedSearchRoutes);
app.use("/api/visit-reviews", visitReviewRoutes);
app.use("/api/v1/journals", journalRoutes);
app.use("/api/agents", agentRoutes);
app.use("/api/landlords", landlordRoutes);
app.use("/api/v1/roommates", roommateRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/expert-help", expertHelpRoutes);
app.use("/api/v1/plans", planRoutes);
app.use("/api/v1/payment", paymentRoutes);
app.use("/api/v1/contacts", contactRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/chatbot", chatbotRouter);
app.use("/api/v1/ai", aiRoutes);
app.use("/api/v1/subscription", subscriptionRouter);
app.use("/api/v1/workflows", workflowRouter);

// Developer and Project routes
app.use("/api/v1/developers", developerRoutes);
app.use("/api/v1/projects", projectRoutes);

// Uncomment to enable seeding and migration routes
//app.use("/api", migrationRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

// Error handling middleware (must be last)
app.use((err, req, res, next) => {
  console.error(err.stack);
  if (res.headersSent) return next(err);

  if (err.name === "ValidationError") {
    return res.status(400).json({
      message: "Validation Error",
      details: Object.values(err.errors).map((e) => e.message),
    });
  }
  if (err.name === "JsonWebTokenError") {
    return res.status(401).json({ message: "Invalid token" });
  }
  if (err.name === "TokenExpiredError") {
    return res.status(401).json({ message: "Token expired" });
  }
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ message: "File too large" });
  }

  const status = err.status || 500;
  // Do not expose internal error details in production
  const message =
    status >= 500 && isProduction
      ? "Internal Server Error"
      : err.message || "Internal Server Error";

  res.status(status).json({
    message,
    ...(process.env.NODE_ENV === "development" && { stack: err.stack }),
  });
});

// ==========================================
// Cron jobs
const SERVER_URL = process.env.SERVER_URL || `http://localhost:${PORT}`;

const keepAlive = async () => {
  const startTime = Date.now();
  const pingTime = new Date();
  let log;

  try {
    const response = await fetch(`${SERVER_URL}/api/ping`);
    const data = await response.json();
    log = {
      status: "success",
      message: data.message,
      statusCode: response.status,
    };
  } catch (error) {
    log = { status: "failed", message: error.message, statusCode: null };
    console.error("❌ Ping cron failed:", error.message);
  }
  const responseTime = Date.now() - startTime;

  try {
    await fetch(`${PDF_SERVICE_URL}/ping`);
  } catch (err) {
    console.error("❌ PDF Service ping failed:", err.message);
  }

  try {
    await PingLog.create({
      ...log,
      pingTime,
      responseTime,
      serverUrl: SERVER_URL,
    });

    // Every 30 minutes, delete logs older than 24 hours
    if (pingTime.getMinutes() % 30 === 0) {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await PingLog.deleteMany({ pingTime: { $lt: oneDayAgo } });
    }
  } catch (err) {
    console.error("❌ Ping log failed:", err.message);
  }
};

const rotateFeaturedProperties = async () => {
  try {
    const picked = await Property.aggregate([
      { $match: { status: "Active" } },
      { $sample: { size: 10 } },
    ]);
    if (picked.length === 0) return;

    const ids = picked.map((p) => p._id);
    // Feature the new ones first, so the list is never empty
    await Property.updateMany({ _id: { $in: ids } }, { isFeatured: true });
    await Property.updateMany(
      { _id: { $nin: ids }, isFeatured: true },
      { isFeatured: false },
    );
    console.log(`🎲 Featured: ${picked.map((p) => p.title).join(", ")}`);
  } catch (err) {
    console.error("❌ Rotation failed:", err.message);
  }
};

const sendSavedSearchAlerts = async () => {
  try {
    const r = await processSavedSearchAlerts();
    if (r.notified > 0) {
      console.log(
        `🔔 Saved search alerts: ${r.notified} notification batch(es); ${r.processed} searches checked`,
      );
    }
  } catch (err) {
    console.error("❌ Saved search alerts failed:", err.message);
  }
};

// Start server
app.listen(PORT, () => {
  console.log(`✅ Server Running at http://localhost:${PORT}`);

  cron.schedule("*/2 * * * *", keepAlive);
  cron.schedule("0 * * * *", rotateFeaturedProperties);
  cron.schedule("*/15 * * * *", sendSavedSearchAlerts);
  console.log("⏰ Cron jobs scheduled");
});
