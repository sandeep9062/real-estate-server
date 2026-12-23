import express from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { createOrder, verifyPayment } from "../controllers/paymentController.js";

const router = express.Router();

// @route   POST /api/v1/payment/create-order
// @access  Private
router.post("/create-order", requireAuth, createOrder);

// @route   POST /api/v1/payment/verify
// @access  Private
router.post("/verify", requireAuth, verifyPayment);

export default router;
