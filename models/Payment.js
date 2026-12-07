const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema({
  bookingId: { type: String, required: true, unique: true, index: true },
  requestKey: { type: String, unique: true, sparse: true },
  razorpayOrderId: { type: String, required: true, unique: true },
  razorpayPaymentId: { type: String, unique: true, sparse: true },
  demoPaymentId: { type: String, unique: true, sparse: true },
  razorpaySignature: { type: String, select: false },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  rental: { type: mongoose.Schema.Types.ObjectId, ref: "Rental" },
  mode: { type: String, enum: ["demo", "razorpay"], default: "razorpay", required: true },
  paymentMethod: { type: String, enum: ["UPI", "Card", "Net Banking"] },
  amount: { type: Number, required: true, min: 1 },
  currency: { type: String, enum: ["INR"], default: "INR", required: true },
  days: { type: Number, required: true, min: 1, max: 90 },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: {
    type: String,
    enum: ["pending", "created", "verifying", "paid", "failed", "cancelled", "refunding", "refunded", "refund_required"],
    default: "created",
    required: true,
  },
  failureReason: { type: String, maxlength: 300 },
  verifiedAt: { type: Date },
}, { timestamps: true });

paymentSchema.index({ user: 1, createdAt: -1 });
paymentSchema.index({ product: 1, createdAt: -1 });

module.exports = mongoose.model("Payment", paymentSchema);
