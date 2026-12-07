const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  rental: { type: mongoose.Schema.Types.ObjectId, ref: "Rental" },
  type: { type: String, required: true, maxlength: 40 },
  message: { type: String, required: true, maxlength: 300 },
  readAt: { type: Date, default: null },
}, { timestamps: true });

notificationSchema.index({ recipient: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
