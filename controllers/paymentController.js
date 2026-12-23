import Razorpay from "razorpay";
import crypto from "crypto";
import Payment from "../models/Payment.js";
import Plan from "../models/Plan.js";
import Subscription from "../models/Subscription.js";

const isPlaceholder = (v) =>
  !v || v.includes("your_key") || v.includes("placeholder");

let razorpay = null;
if (
  !isPlaceholder(process.env.RAZORPAY_KEY_ID) &&
  !isPlaceholder(process.env.RAZORPAY_KEY_SECRET)
) {
  razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

const UNAVAILABLE =
  "Payment service is temporarily unavailable. Please try again later.";
const PENDING_ACTIVATION =
  "Your payment was received, but subscription activation is pending. Please don't pay again.";

const fail = (res, code, message) =>
  res.status(code).json({ success: false, message });

const timingSafeCompare = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const hmac = (data, secret) =>
  crypto.createHmac("sha256", secret).update(data).digest("hex");

const FREQUENCY = {
  month: "monthly",
  year: "yearly",
  week: "weekly",
  day: "daily",
};

// Returns a new Date and never changes the start date
const addPeriod = (start, period) => {
  const end = new Date(start);
  if (period === "day") end.setDate(end.getDate() + 1);
  else if (period === "week") end.setDate(end.getDate() + 7);
  else if (period === "month") end.setMonth(end.getMonth() + 1);
  else end.setFullYear(end.getFullYear() + 1);
  // Jan 31 + 1 month should be the end of February, not early March
  if (
    (period === "month" || period === "year") &&
    end.getDate() !== start.getDate()
  ) {
    end.setDate(0);
  }
  return end;
};

// Safe to call from both verify and webhook: only one caller can claim a payment
const activateSubscription = async (paymentDocId) => {
  const payment = await Payment.findOneAndUpdate(
    {
      _id: paymentDocId,
      subscriptionActivated: false,
      status: { $ne: "refunded" },
    },
    { subscriptionActivated: true, status: "paid" },
    { new: true },
  );
  if (!payment) return null;

  try {
    const plan = await Plan.findById(payment.plan);
    if (!plan) throw new Error("Plan not found");

    const startDate = new Date();
    return await Subscription.create({
      name: plan.name,
      price: payment.amount,
      currency: payment.currency,
      frequency: FREQUENCY[plan.period] ?? plan.period,
      category: plan.category,
      paymentMethod: "razorpay",
      status: "active",
      startDate,
      renewalDate: addPeriod(startDate, plan.period),
      user: payment.user,
    });
  } catch (error) {
    // Release the claim so a retry can activate it
    await Payment.updateOne(
      { _id: paymentDocId },
      { subscriptionActivated: false },
    );
    throw error;
  }
};

export const createOrder = async (req, res) => {
  try {
    if (!razorpay) return fail(res, 503, UNAVAILABLE);

    const { planId } = req.body;
    const userId = req.user._id;

    if (!planId || !/^[a-f\d]{24}$/i.test(String(planId))) {
      return fail(
        res,
        400,
        "Invalid subscription plan. Please select a valid plan.",
      );
    }

    const plan = await Plan.findById(planId);
    if (!plan || !plan.isActive) {
      return fail(res, 404, "The selected plan is no longer available.");
    }
    if (plan.price === 0)
      return fail(res, 400, "This plan does not require payment.");

    const amountInPaise = Math.round(plan.price * 100);
    const respond = (orderId) =>
      res.status(200).json({
        success: true,
        data: {
          orderId,
          amount: amountInPaise,
          currency: "INR",
          key: process.env.RAZORPAY_KEY_ID,
        },
      });

    const existing = await Payment.findOne({
      user: userId,
      plan: plan._id,
      status: { $in: ["pending", "processing", "verification_pending"] },
    });

    if (existing) {
      if (existing.status !== "pending") {
        return fail(
          res,
          409,
          "A payment is already being processed for this plan.",
        );
      }
      // The user closed checkout earlier: reuse the order if the price is unchanged
      if (existing.amount === plan.price)
        return respond(existing.razorpayOrderId);
      await Payment.updateOne(
        { _id: existing._id, status: "pending" },
        { status: "cancelled" },
      );
    }

    // Razorpay allows at most 40 characters
    const receipt = `rcpt_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

    let order;
    try {
      order = await razorpay.orders.create({
        amount: amountInPaise,
        currency: "INR",
        receipt,
        notes: {
          planId: String(plan._id),
          planName: plan.name,
          userId: String(userId),
        },
      });
    } catch (err) {
      console.error(
        "Razorpay order creation error:",
        err.error?.description ?? err.message,
      );
      return fail(res, 503, UNAVAILABLE);
    }

    await Payment.create({
      user: userId,
      plan: plan._id,
      razorpayOrderId: order.id,
      amount: plan.price,
      currency: "INR",
      receipt,
    });

    return respond(order.id);
  } catch (error) {
    console.error("createOrder error:", error.message);
    return fail(
      res,
      500,
      "Something went wrong while preparing your payment. Please try again.",
    );
  }
};

export const verifyPayment = async (req, res) => {
  try {
    if (!razorpay) return fail(res, 503, UNAVAILABLE);

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
      req.body;
    const ids = [razorpay_order_id, razorpay_payment_id, razorpay_signature];
    if (!ids.every((v) => typeof v === "string" && v)) {
      return fail(res, 400, "Missing payment details");
    }

    const payment = await Payment.findOne({
      razorpayOrderId: razorpay_order_id,
      user: req.user._id,
    });
    if (!payment) return fail(res, 404, "Payment record not found");

    const expected = hmac(
      `${razorpay_order_id}|${razorpay_payment_id}`,
      process.env.RAZORPAY_KEY_SECRET,
    );
    // A bad request must not change the stored payment
    if (!timingSafeCompare(expected, razorpay_signature)) {
      return fail(
        res,
        400,
        "Payment verification failed. Contact support if money was deducted.",
      );
    }

    if (payment.status === "refunded")
      return fail(res, 400, "This payment was refunded.");

    let remote;
    try {
      remote = await razorpay.payments.fetch(razorpay_payment_id);
    } catch (err) {
      console.error(
        "Razorpay payment fetch error:",
        err.error?.description ?? err.message,
      );
      return fail(
        res,
        503,
        "We couldn't confirm your payment yet. Please check again before retrying.",
      );
    }

    const details = {
      razorpayPaymentId: razorpay_payment_id,
      razorpaySignature: razorpay_signature,
    };

    if (remote.status !== "captured") {
      await Payment.updateOne(
        { _id: payment._id, status: { $ne: "paid" } },
        { ...details, status: "verification_pending" },
      );
      return fail(
        res,
        202,
        "Your payment is being verified. Please check again shortly.",
      );
    }

    if (
      remote.amount !== Math.round(payment.amount * 100) ||
      remote.currency !== payment.currency
    ) {
      await Payment.updateOne(
        { _id: payment._id, status: { $ne: "paid" } },
        { ...details, status: "failed" },
      );
      return fail(
        res,
        400,
        "We couldn't verify your payment. Please contact support.",
      );
    }

    await Payment.updateOne(
      { _id: payment._id },
      { ...details, paymentMethod: remote.method },
    );

    let subscription;
    try {
      subscription = await activateSubscription(payment._id);
    } catch (err) {
      console.error("Subscription activation error:", err.message);
      return fail(res, 202, PENDING_ACTIVATION);
    }

    const plan = await Plan.findById(payment.plan);
    return res.status(200).json({
      success: true,
      message: "Payment successful! Your subscription has been activated.",
      data: {
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        subscription,
        planName: plan?.name,
      },
    });
  } catch (error) {
    console.error("verifyPayment error:", error.message);
    return fail(
      res,
      500,
      "We couldn't verify your payment. Contact support if money was deducted.",
    );
  }
};

export const webhook = async (req, res) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) return fail(res, 500, "Webhook secret not configured");

    // req.body must be the raw Buffer from express.raw()
    if (!Buffer.isBuffer(req.body))
      return fail(res, 500, "Webhook needs the raw request body");

    const digest = hmac(req.body, secret);
    if (!timingSafeCompare(digest, req.headers["x-razorpay-signature"] || "")) {
      return fail(res, 400, "Invalid webhook signature");
    }

    const { event, payload } = JSON.parse(req.body.toString()) || {};
    const entity = payload?.payment?.entity;
    if (!entity?.order_id || !entity?.id) {
      return res
        .status(200)
        .json({ success: true, message: "No payment data" });
    }

    const payment = await Payment.findOne({ razorpayOrderId: entity.order_id });
    if (!payment)
      return res.status(200).json({ success: true, message: "Unknown order" });

    if (event === "payment.captured") {
      await Payment.updateOne(
        { _id: payment._id, status: { $ne: "refunded" } },
        {
          status: "paid",
          razorpayPaymentId: entity.id,
          paymentMethod: entity.method || null,
        },
      );
      await activateSubscription(payment._id);
    } else if (event === "payment.failed") {
      // A late failure event must not overwrite a successful payment
      await Payment.updateOne(
        { _id: payment._id, status: { $nin: ["paid", "refunded"] } },
        { status: "failed", razorpayPaymentId: entity.id },
      );
    }

    return res
      .status(200)
      .json({ success: true, message: "Webhook processed" });
  } catch (error) {
    console.error("webhook error:", error.message);
    return fail(res, 500, "Webhook processing failed");
  }
};
