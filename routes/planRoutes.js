import express from "express";
import { getAllPlans } from "../controllers/planController.js";

const router = express.Router();

// @route   GET /api/v1/plans
// @access  Public
router.get("/", getAllPlans);

export default router;
