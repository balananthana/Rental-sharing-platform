const mongoose = require("mongoose");

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  category: { type: String, required: true },
  subcategory: { type: String, required: true },
  pricePerDay: { type: Number, required: true, min: 1 },
  image: { type: String, default: "" },
  available: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true },
  checkoutLockId: { type: String, select: false },
  checkoutLockUntil: { type: Date, select: false },
  rating: { type: Number, default: 4.8, min: 0, max: 5 },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

productSchema.index({ category: 1, subcategory: 1, createdAt: -1 });
productSchema.index({ name: "text", description: "text" });

module.exports = mongoose.model("Product", productSchema);
