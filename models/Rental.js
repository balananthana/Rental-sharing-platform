const mongoose = require("mongoose");

const rentalSchema = new mongoose.Schema({
  bookingId: { type: String, unique: true, sparse: true, index: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
  renter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  days: { type: Number, required: true, min: 1, max: 90 },
  totalPrice: { type: Number, required: true, min: 1 },
  deliveryAddress: {
    fullName: { type: String, trim: true, maxlength: 80 },
    phone: { type: String, trim: true, maxlength: 24 },
    houseNumber: { type: String, trim: true, maxlength: 80 },
    street: { type: String, trim: true, maxlength: 120 },
    city: { type: String, trim: true, maxlength: 80 },
    state: { type: String, trim: true, maxlength: 80 },
    pincode: { type: String, trim: true, maxlength: 12 },
  },
  deliveryStatus: {
    type: String,
    enum: ["order_confirmed", "out_for_delivery", "delivered", "returned"],
    default: "order_confirmed",
    required: true,
  },
  status: { type: String, enum: ["awaiting_payment", "pending", "approved", "confirmed", "declined", "cancelled"], default: "pending" },
  holdExpiresAt: { type: Date },
}, { timestamps: true });

rentalSchema.index({ product: 1, status: 1, startDate: 1, endDate: 1 });
rentalSchema.index({ renter: 1, createdAt: -1 });
rentalSchema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.model("Rental", rentalSchema);
