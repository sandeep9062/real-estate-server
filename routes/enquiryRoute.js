import express from "express";
import {
  createEnquiry,
  getAllEnquiries,
  updateEnquiryStatus,
  deleteEnquiry,
} from "../controllers/enquiryController.js";
import { checkAdmin, protect } from "../middlewares/authMiddleware.js";
const router = express.Router();

router.post("/", createEnquiry);
router.get("/", getAllEnquiries);
router.patch("/:id", updateEnquiryStatus);
router.delete("/:id", protect, checkAdmin, deleteEnquiry);

export default router;
