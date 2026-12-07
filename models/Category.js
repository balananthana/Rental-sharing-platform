const mongoose = require("mongoose");

const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true, maxlength: 60 },
  subcategories: { type: [String], required: true, validate: (values) => values.length > 0 },
  image: { type: String, default: "" },
  note: { type: String, default: "", maxlength: 120 },
  isActive: { type: Boolean, default: true, required: true },
}, { timestamps: true });

module.exports = mongoose.model("Category", categorySchema);
