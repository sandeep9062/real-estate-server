import Plan from "../models/Plan.js";

// @desc    Get all active pricing plans grouped by category
// @route   GET /api/v1/plans
// @access  Public
export const getAllPlans = async (req, res) => {
  try {
    const plans = await Plan.find({ isActive: true }).sort({
      category: 1,
      sortOrder: 1,
    });

    const grouped = { seekers: [], agents: [], landlords: [] };
    plans.forEach((p) => {
      const obj = {
        _id: p._id,
        name: p.name,
        category: p.category,
        tag: p.tag,
        description: p.description,
        price: p.price,
        period: p.period,
        color: p.color,
        highlight: p.highlight,
        badge: p.badge,
        cta: p.cta,
        features: p.features,
        sortOrder: p.sortOrder,
        isActive: p.isActive,
      };
      if (grouped[p.category]) {
        grouped[p.category].push(obj);
      }
    });

    res.status(200).json({
      success: true,
      data: grouped,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Server Error",
      error: error.message,
    });
  }
};
