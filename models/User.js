const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  salt: { type: String, required: true, select: false },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["user", "admin"], default: "user", required: true },
  isActive: { type: Boolean, default: true, required: true },
  phone: { type: String, trim: true, maxlength: 24, default: "" },
  address: {
    houseNumber: { type: String, trim: true, maxlength: 80, default: "" },
    street: { type: String, trim: true, maxlength: 120, default: "" },
    city: { type: String, trim: true, maxlength: 80, default: "" },
    state: { type: String, trim: true, maxlength: 80, default: "" },
    pincode: { type: String, trim: true, maxlength: 12, default: "" },
  },
}, { timestamps: true });

userSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this.id,
    name: this.name,
    email: this.email,
    role: this.role || "user",
    createdAt: this.createdAt,
    phone: this.phone || "",
    address: this.address || {},
  };
};

module.exports = mongoose.model("User", userSchema);
