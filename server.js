const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const Razorpay = require("razorpay");

const User = require("./models/User");
const Product = require("./models/Product");
const Rental = require("./models/Rental");
const Payment = require("./models/Payment");
const Category = require("./models/Category");
const Notification = require("./models/Notification");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID;
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const razorpay = RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET
  ? new Razorpay({ key_id: RAZORPAY_KEY_ID, key_secret: RAZORPAY_KEY_SECRET })
  : null;
const PAYMENT_HOLD_MINUTES = 15;
const PRODUCT_CHECKOUT_LOCK_SECONDS = 120;
const DEMO_OWNER_EMAIL = "hello@rentique.local";
const categories = {
  Furniture: ["Sofas", "Chairs", "Tables", "Beds"],
  Electronics: ["Laptops", "Mobiles", "Headphones", "Cameras", "Speakers", "Gaming consoles"],
  Fashion: ["Dresses", "Tops", "T-shirts", "Pants", "Sarees", "Accessories"],
  Books: ["Textbooks", "Novels", "Guides"],
  "Sports Equipment": ["Bats", "Rackets", "Footballs"],
  "Musical Instruments": ["Guitars", "Keyboards", "Violins"],
  "Rooms & Properties": ["Rooms", "Apartments"],
  "Event Supplies": ["Decorations", "Projectors", "Chairs"],
  "Home Appliances": ["Coffee makers", "Vacuum cleaners", "Air purifiers", "Washers", "Refrigerators", "Kitchen appliances"],
};
categories.Furniture.push("Storage", "Lighting");
categories.Books.push("Comics", "Art books", "Cookbooks");
categories["Sports Equipment"].push("Bicycles", "Fitness gear", "Camping gear");
categories["Musical Instruments"].push("Drums", "Microphones", "Accessories");
categories["Rooms & Properties"].push("Holiday homes", "Workspaces");
categories["Event Supplies"].push("Sound systems", "Tableware", "Lighting");
const categoryDetails = {
  Furniture: ["photo-1555041469-a586c61ea9bc", "A softer place to land"],
  Electronics: ["photo-1496181133206-80ce9b88a853", "For ideas in motion"],
  Fashion: ["photo-1539008835657-9e8e9680c956", "A little something special"],
  Books: ["photo-1544947950-fa07a98d237f", "Stories worth keeping"],
  "Sports Equipment": ["photo-1461896836934-ffe607ba8211", "Find your next stride"],
  "Musical Instruments": ["photo-1510915361894-db8b60106cb1", "Make a little music"],
  "Rooms & Properties": ["photo-1522708323590-d24dbb6b0267", "Somewhere new to be"],
  "Event Supplies": ["photo-1511795409834-ef04bbd61622", "Make moments together"],
  "Home Appliances": ["photo-1556911220-e15b29be8c8f", "Everyday, made easier"],
};

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function createToken(user) {
  return jwt.sign({ sub: user.id }, JWT_SECRET, { expiresIn: "7d", issuer: "rentique" });
}

function setAuthCookie(res, token) {
  res.cookie("rentique_admin_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/admin",
  });
}

function cookieValue(req, name) {
  const cookies = (req.headers.cookie || "").split(";");
  const entry = cookies.find((item) => item.trim().startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.trim().slice(name.length + 1)) : "";
}

async function loadAuthenticatedUser(token) {
  const payload = jwt.verify(token, JWT_SECRET, { issuer: "rentique" });
  if (!payload.sub) return null;
  const user = await User.findById(payload.sub);
  if (!user || user.isActive === false) return null;
  return user;
}

async function requireAuth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Please sign in to continue." });
  try {
    const user = await loadAuthenticatedUser(token);
    if (!user) return res.status(401).json({ error: "Your account is unavailable. Please sign in again." });
    req.user = user;
    req.userId = user.id;
    req.userRole = user.role || "user";
    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError" || error.name === "CastError") {
      return res.status(401).json({ error: "Your session is invalid or expired. Please sign in again." });
    }
    next(error);
  }
}

function requireAdmin(req, res, next) {
  if (req.userRole !== "admin") return res.status(403).json({ error: "Admin access is required." });
  next();
}

function requireUser(req, res, next) {
  if (req.userRole !== "user") return res.status(403).json({ error: "This action is only available to user accounts." });
  next();
}

async function requireAdminPage(req, res, next) {
  try {
    const user = await loadAuthenticatedUser(cookieValue(req, "rentique_admin_session"));
    if (!user || (user.role || "user") !== "admin") return res.redirect("/");
    res.sendFile(path.join(__dirname, "views", "admin.html"));
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError" || error.name === "CastError") return res.redirect("/");
    next(error);
  }
}

function requireRazorpay(res) {
  if (!razorpay) {
    res.status(503).json({ error: "Razorpay test keys are not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to .env." });
    return false;
  }
  return true;
}

function validDateAndDuration(startDate, days) {
  const duration = Number(days);
  const start = new Date(startDate);
  if (!Number.isInteger(duration) || duration < 1 || duration > 90 || Number.isNaN(start.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (start < today) return null;
  const end = new Date(start);
  end.setDate(end.getDate() + duration);
  return { start, end, duration };
}

async function reservationConflict(productId, start, end, exceptRentalId) {
  const now = new Date();
  const filter = {
    product: productId,
    status: { $in: ["pending", "approved", "confirmed", "awaiting_payment"] },
    startDate: { $lt: end },
    endDate: { $gt: start },
    $or: [
      { status: { $in: ["pending", "approved", "confirmed"] } },
      { status: "awaiting_payment", holdExpiresAt: { $gt: now } },
    ],
  };
  if (exceptRentalId) filter._id = { $ne: exceptRentalId };
  return Rental.exists(filter);
}

async function withProductCheckoutLock(productId, work) {
  const lockId = crypto.randomUUID();
  const now = new Date();
  const lockedProduct = await Product.findOneAndUpdate(
    {
      _id: productId,
      isActive: true,
      available: true,
      $or: [
        { checkoutLockUntil: { $exists: false } },
        { checkoutLockUntil: null },
        { checkoutLockUntil: { $lt: now } },
      ],
    },
    { $set: { checkoutLockId: lockId, checkoutLockUntil: new Date(now.getTime() + PRODUCT_CHECKOUT_LOCK_SECONDS * 1000) } },
    { returnDocument: "after" },
  );
  if (!lockedProduct) return null;
  try {
    return await work(lockedProduct);
  } finally {
    await Product.updateOne(
      { _id: productId, checkoutLockId: lockId },
      { $unset: { checkoutLockId: "", checkoutLockUntil: "" } },
    ).catch((error) => console.error("Could not release product checkout lock:", error.message));
  }
}

async function refundCapturedPayment(payment, reason) {
  if (payment.mode === "demo" || !razorpay || !payment.razorpayPaymentId) throw new Error("Cannot refund payment: gateway details are unavailable.");
  const claimed = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: ["paid", "refund_required"] } },
    { $set: { status: "refunding" } },
    { returnDocument: "after" },
  );
  if (!claimed) throw new Error("This payment refund is already processing or has already completed.");
  try {
    const refund = await razorpay.payments.refund(claimed.razorpayPaymentId, {
      amount: claimed.amount,
      notes: { bookingId: claimed.bookingId, reason: String(reason).slice(0, 200) },
    });
    claimed.status = "refunded";
    claimed.failureReason = String(reason).slice(0, 300);
    await claimed.save();
    payment.status = claimed.status;
    payment.failureReason = claimed.failureReason;
    return refund;
  } catch (error) {
    await Payment.updateOne(
      { _id: claimed._id, status: "refunding" },
      { $set: { status: "refund_required", failureReason: error.message.slice(0, 300) } },
    );
    throw error;
  }
}

async function attachRentalPayments(rentals) {
  if (!rentals.length) return rentals;
  const payments = await Payment.find({ rental: { $in: rentals.map((rental) => rental._id) } })
    .select("rental mode paymentMethod amount status demoPaymentId")
    .lean();
  const byRental = new Map(payments.map((payment) => [String(payment.rental), payment]));
  return rentals.map((rental) => ({ ...rental, payment: byRental.get(String(rental._id)) || null }));
}

async function initializeAdminAccount() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email && !password) {
    await User.updateMany({ role: "admin" }, { $set: { role: "user" } });
    return;
  }
  if (!email || !password || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128) {
    throw new Error("Configure both ADMIN_EMAIL and an ADMIN_PASSWORD of 12–128 characters, or leave both empty.");
  }
  await User.updateMany({ role: "admin", email: { $ne: email } }, { $set: { role: "user" } });
  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(key.toString("hex")));
  });
  const existing = await User.findOne({ email }).select("+salt +passwordHash");
  if (existing) {
    existing.name = existing.name || "RENTIQUE Administrator";
    existing.salt = salt;
    existing.passwordHash = passwordHash;
    existing.role = "admin";
    existing.isActive = true;
    await existing.save();
  } else {
    await User.create({ name: "RENTIQUE Administrator", email, salt, passwordHash, role: "admin" });
  }
  console.log(`Configured admin account: ${email}`);
}

function validateProduct(body, categoryMap = categories) {
  const { name, description, category, subcategory, pricePerDay, image } = body;
  if (typeof name !== "string" || name.trim().length < 3 || name.length > 100) return "Name must be 3–100 characters.";
  if (typeof description !== "string" || description.trim().length < 15 || description.length > 2000) return "Description must be 15–2,000 characters.";
  if (typeof category !== "string" || !Object.prototype.hasOwnProperty.call(categoryMap, category)) return "Choose a valid category.";
  if (typeof subcategory !== "string") return "Choose a valid subcategory.";
  if (!categoryMap[category].includes(subcategory)) return "Choose a valid subcategory.";
  if (!Number.isFinite(Number(pricePerDay)) || Number(pricePerDay) < 1) return "Enter a rental price of at least one.";
  if (image !== undefined && typeof image !== "string") return "Image must be a URL or uploaded RENTIQUE image.";
  if (image && !(/^https?:\/\//i.test(image) || /^\/api\/images\/[a-f0-9]{24}$/i.test(image))) {
    return "Image must be a valid http or https URL or an uploaded RENTIQUE image.";
  }
  return null;
}

function rasterImageType(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return "";
}

async function initializeCategories() {
  for (const [name, subcategories] of Object.entries(categories)) {
    const [photo, note] = categoryDetails[name] || ["", ""];
    await Category.updateOne(
      { name },
      {
        $setOnInsert: {
          name,
          subcategories,
          image: photo ? `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=700&q=80` : "",
          note,
          isActive: true,
        },
      },
      { upsert: true },
    );
  }
}

async function categoryMapFromDatabase() {
  const rows = await Category.find({ isActive: true }).select("name subcategories").lean();
  return Object.fromEntries(rows.map((category) => [category.name, category.subcategories]));
}

async function notifyUser(recipient, rental, type, message) {
  if (!recipient) return;
  await Notification.create({ recipient, rental, type, message });
}

function validateDeliveryAddress(address) {
  const fields = ["fullName", "phone", "houseNumber", "street", "city", "state", "pincode"];
  if (!address || typeof address !== "object") return "Enter a delivery address.";
  for (const field of fields) {
    if (typeof address[field] !== "string" || !address[field].trim()) return `Enter your ${field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}.`;
    if (address[field].trim().length > (field === "street" ? 120 : 80)) return `${field} is too long.`;
  }
  if (!/^[+0-9 ()-]{8,24}$/.test(address.phone)) return "Enter a valid phone number.";
  if (!/^[0-9]{6}$/.test(address.pincode)) return "Enter a valid 6-digit pincode.";
  return null;
}

app.get("/api/categories", async (req, res, next) => {
  try {
    res.json(await categoryMapFromDatabase());
  } catch (error) {
    next(error);
  }
});

app.get("/api/categories/catalog", async (req, res, next) => {
  try {
    const categoriesList = await Category.find({ isActive: true }).sort({ name: 1 }).lean();
    res.json({ categories: categoriesList });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/register", async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    if (!name || name.trim().length < 2 || name.length > 80) return res.status(400).json({ error: "Name must be 2–80 characters." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "")) return res.status(400).json({ error: "Enter a valid email address." });
    if (typeof password !== "string" || password.length < 8 || password.length > 128) return res.status(400).json({ error: "Password must be 8–128 characters." });
    const normalizedEmail = email.trim().toLowerCase();
    if (await User.exists({ email: normalizedEmail })) return res.status(409).json({ error: "An account with this email already exists." });
    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = await new Promise((resolve, reject) => {
      crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(key.toString("hex")));
    });
    const user = await User.create({ name: name.trim(), email: normalizedEmail, salt, passwordHash, role: "user" });
    const token = createToken(user);
    setAuthCookie(res, token);
    res.status(201).json({ token, user: user.toPublicJSON() });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: "An account with this email already exists." });
    next(error);
  }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email || "").trim().toLowerCase() }).select("+salt +passwordHash");
    if (!user || user.isActive === false || typeof password !== "string") return res.status(401).json({ error: "Email or password is incorrect." });
    const attemptedHash = await new Promise((resolve, reject) => {
      crypto.scrypt(password, user.salt, 64, (err, key) => err ? reject(err) : resolve(key));
    });
    const storedHash = Buffer.from(user.passwordHash, "hex");
    if (attemptedHash.length !== storedHash.length || !crypto.timingSafeEqual(attemptedHash, storedHash)) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }
    const token = createToken(user);
    setAuthCookie(res, token);
    res.json({ token, user: user.toPublicJSON() });
  } catch (error) {
    next(error);
  }
});

app.get("/api/auth/me", requireAuth, async (req, res, next) => {
  res.json({ user: req.user.toPublicJSON() });
});

app.patch("/api/users/me", requireAuth, requireUser, async (req, res, next) => {
  try {
    const { name, phone, address } = req.body;
    if (name !== undefined) {
      if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80) {
        return res.status(400).json({ error: "Name must be 2–80 characters." });
      }
      req.user.name = name.trim();
    }
    if (phone !== undefined) {
      if (typeof phone !== "string" || (phone && !/^[+0-9 ()-]{8,24}$/.test(phone))) {
        return res.status(400).json({ error: "Enter a valid phone number." });
      }
      req.user.phone = phone.trim();
    }
    if (address !== undefined) {
      if (!address || typeof address !== "object" || Array.isArray(address)) return res.status(400).json({ error: "Enter a valid profile address." });
      const fields = ["houseNumber", "street", "city", "state", "pincode"];
      for (const field of fields) {
        if (typeof address[field] !== "string" || address[field].length > 120) {
          return res.status(400).json({ error: `Enter a valid ${field}.` });
        }
      }
      if (address.pincode && !/^[0-9]{6}$/.test(address.pincode)) return res.status(400).json({ error: "Enter a valid 6-digit pincode." });
      req.user.address = Object.fromEntries(fields.map((field) => [field, address[field].trim()]));
    }
    await req.user.save();
    res.json({ user: req.user.toPublicJSON() });
  } catch (error) {
    next(error);
  }
});

app.get("/api/dashboard/overview", requireAuth, requireUser, async (req, res, next) => {
  try {
    const [listings, incomingRequests, rentalRequests, activeRentals, paidAmount, unreadNotifications] = await Promise.all([
      Product.countDocuments({ owner: req.userId, isActive: true }),
      Rental.countDocuments({ owner: req.userId, status: "pending" }),
      Rental.countDocuments({ renter: req.userId, status: "pending" }),
      Rental.countDocuments({ renter: req.userId, status: "confirmed", deliveryStatus: { $ne: "returned" } }),
      Payment.aggregate([{ $match: { user: req.user._id, status: "paid" } }, { $group: { _id: null, amount: { $sum: "$amount" } } }]),
      Notification.countDocuments({ recipient: req.user._id, readAt: null }),
    ]);
    res.json({ stats: { listings, incomingRequests, rentalRequests, activeRentals, paidAmount: paidAmount[0]?.amount || 0, unreadNotifications } });
  } catch (error) {
    next(error);
  }
});

app.get("/api/notifications/mine", requireAuth, requireUser, async (req, res, next) => {
  try {
    const notifications = await Notification.find({ recipient: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ notifications });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/notifications/:id/read", requireAuth, requireUser, async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user._id, readAt: null },
      { $set: { readAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!notification) return res.status(404).json({ error: "Unread notification not found." });
    res.json({ notification });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Notification not found." });
    next(error);
  }
});

app.post("/api/auth/logout", (req, res) => {
  res.clearCookie("rentique_admin_session", { path: "/admin", sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  res.json({ message: "Signed out." });
});

app.get("/api/admin/overview", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [users, listings, categoriesCount, rentalCounts, paymentSummary, monthlyRentals, activeRentals] = await Promise.all([
      User.countDocuments({ role: "user" }),
      Product.countDocuments({ isActive: true, available: true }),
      Category.countDocuments({ isActive: true }),
      Rental.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      Payment.aggregate([
        { $match: { status: "paid" } },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$amount" } } },
      ]),
      Rental.aggregate([
        { $match: { createdAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 5, 1) } } },
        { $group: { _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } }, count: { $sum: 1 } } },
      ]),
      Rental.countDocuments({ status: "confirmed", deliveryStatus: { $ne: "returned" } }),
    ]);
    const rentalStatusCounts = Object.fromEntries(rentalCounts.map(({ _id, count }) => [_id, count]));
    const monthly = Array.from({ length: 6 }, (_, index) => {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() - (5 - index));
      const row = monthlyRentals.find((item) => item._id.year === date.getFullYear() && item._id.month === date.getMonth() + 1);
      return { label: date.toLocaleString("en", { month: "short" }), count: row?.count || 0 };
    });
    res.json({
      stats: {
        users,
        listings,
        categories: categoriesCount,
        rentals: Object.values(rentalStatusCounts).reduce((sum, count) => sum + count, 0),
        pendingRequests: rentalStatusCounts.pending || 0,
        activeRentals,
        paidPayments: paymentSummary[0]?.count || 0,
        paidAmount: paymentSummary[0]?.amount || 0,
      },
      rentalStatusCounts,
      monthlyRentals: monthly,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/users", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const users = await User.find().select("name email role isActive createdAt").sort({ createdAt: -1 }).limit(500).lean();
    res.json({ users });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/categories", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const categoriesList = await Category.find().sort({ name: 1 }).lean();
    res.json({ categories: categoriesList });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/categories", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { name, subcategories, image = "", note = "" } = req.body;
    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 60) return res.status(400).json({ error: "Category name must be 2–60 characters." });
    if (!Array.isArray(subcategories) || !subcategories.length || subcategories.length > 30
      || subcategories.some((item) => typeof item !== "string" || item.trim().length < 2 || item.trim().length > 60)) {
      return res.status(400).json({ error: "Add between 1 and 30 valid subcategories." });
    }
    if (image && !/^https?:\/\//i.test(image)) return res.status(400).json({ error: "Image must be a valid http or https URL." });
    const category = await Category.create({
      name: name.trim(),
      subcategories: [...new Set(subcategories.map((item) => item.trim()))],
      image,
      note: String(note).slice(0, 120),
    });
    res.status(201).json({ category });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: "That category already exists." });
    next(error);
  }
});

app.patch("/api/admin/categories/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const updates = {};
    if (req.body.isActive !== undefined) {
      if (typeof req.body.isActive !== "boolean") return res.status(400).json({ error: "isActive must be true or false." });
      updates.isActive = req.body.isActive;
    }
    if (req.body.subcategories !== undefined) {
      if (!Array.isArray(req.body.subcategories) || !req.body.subcategories.length
        || req.body.subcategories.some((item) => typeof item !== "string" || item.trim().length < 2 || item.trim().length > 60)) {
        return res.status(400).json({ error: "Add valid subcategories." });
      }
      updates.subcategories = [...new Set(req.body.subcategories.map((item) => item.trim()))];
    }
    if (req.body.image !== undefined) {
      if (req.body.image && !/^https?:\/\//i.test(req.body.image)) return res.status(400).json({ error: "Image must be a valid http or https URL." });
      updates.image = req.body.image;
    }
    if (req.body.note !== undefined) {
      if (typeof req.body.note !== "string" || req.body.note.length > 120) return res.status(400).json({ error: "Category note must be 120 characters or fewer." });
      updates.note = req.body.note.trim();
    }
    if (!Object.keys(updates).length) return res.status(400).json({ error: "Provide category changes." });
    const category = await Category.findByIdAndUpdate(req.params.id, { $set: updates }, { returnDocument: "after", runValidators: true });
    if (!category) return res.status(404).json({ error: "Category not found." });
    res.json({ category });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Category not found." });
    next(error);
  }
});

app.patch("/api/admin/users/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    if (typeof req.body.isActive !== "boolean") return res.status(400).json({ error: "isActive must be true or false." });
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found." });
    if (user.role === "admin") return res.status(403).json({ error: "Admin accounts cannot be disabled here." });
    user.isActive = req.body.isActive;
    await user.save();
    res.json({ user: user.toPublicJSON(), isActive: user.isActive });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "User not found." });
    next(error);
  }
});

app.get("/api/admin/products", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const products = await Product.find().populate("owner", "name email").sort({ createdAt: -1 }).limit(500).lean();
    res.json({ products });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/admin/products/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ error: "Listing not found." });
    const fields = ["name", "description", "category", "subcategory", "pricePerDay", "image", "available", "isActive"];
    const updates = Object.fromEntries(fields.filter((field) => req.body[field] !== undefined).map((field) => [field, req.body[field]]));
    if (!Object.keys(updates).length) return res.status(400).json({ error: "Provide listing changes." });
    for (const field of ["available", "isActive"]) {
      if (updates[field] !== undefined && typeof updates[field] !== "boolean") {
        return res.status(400).json({ error: `${field} must be true or false.` });
      }
    }
    const merged = { ...product.toObject(), ...updates };
    const categoriesList = await Category.find().select("name subcategories").lean();
    const categoryMap = Object.fromEntries(categoriesList.map((category) => [category.name, category.subcategories]));
    const invalid = validateProduct(merged, categoryMap);
    if (invalid) return res.status(400).json({ error: invalid });
    Object.assign(product, updates);
    await product.save();
    res.json({ product });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Listing not found." });
    next(error);
  }
});

app.delete("/api/admin/products/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: false } },
      { returnDocument: "after" },
    );
    if (!product) return res.status(404).json({ error: "Listing not found." });
    res.json({ message: "Listing removed from the marketplace. Rental and payment history was preserved." });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Listing not found." });
    next(error);
  }
});

app.post(
  "/api/admin/products/:id/image",
  requireAuth,
  requireAdmin,
  express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "5mb" }),
  async (req, res, next) => {
    try {
      const product = await Product.findById(req.params.id);
      if (!product) return res.status(404).json({ error: "Listing not found." });
      if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "Choose a JPEG, PNG, or WebP image file." });
      const contentType = rasterImageType(req.body);
      if (!contentType || contentType !== req.get("Content-Type")?.split(";")[0].toLowerCase()) {
        return res.status(400).json({ error: "The image contents do not match the selected JPEG, PNG, or WebP file type." });
      }

      const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "productImages" });
      const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[contentType];
      const upload = bucket.openUploadStream(`product-${product.id}.${extension}`, {
        metadata: { contentType, productId: product.id },
      });
      const uploaded = new Promise((resolve, reject) => {
        upload.once("finish", resolve);
        upload.once("error", reject);
      });
      upload.end(req.body);
      await uploaded;

      const previousImage = product.image;
      product.image = `/api/images/${upload.id.toString()}`;
      try {
        await product.save();
      } catch (error) {
        await bucket.delete(upload.id).catch((cleanupError) => console.error("Could not remove an unreferenced product image:", cleanupError.message));
        throw error;
      }

      const previousId = typeof previousImage === "string" ? previousImage.match(/^\/api\/images\/([a-f0-9]{24})$/i)?.[1] : null;
      if (previousId && !(await Product.exists({ _id: { $ne: product._id }, image: previousImage }))) {
        await bucket.delete(new mongoose.Types.ObjectId(previousId)).catch((error) => console.error("Could not remove a replaced product image:", error.message));
      }
      res.json({ product });
    } catch (error) {
      if (error.name === "CastError") return res.status(404).json({ error: "Listing not found." });
      if (error.type === "entity.too.large") return res.status(413).json({ error: "Image must be 5 MB or smaller." });
      next(error);
    }
  },
);

app.get("/api/images/:id", async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).json({ error: "Image not found." });
    const id = new mongoose.Types.ObjectId(req.params.id);
    const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "productImages" });
    const file = await bucket.find({ _id: id }).next();
    if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.metadata?.contentType)) {
      return res.status(404).json({ error: "Image not found." });
    }
    res.type(file.metadata.contentType);
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    const download = bucket.openDownloadStream(id);
    download.once("error", (error) => {
      if (!res.headersSent) next(error);
      else res.destroy(error);
    });
    download.pipe(res);
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/rentals", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const rentals = await Rental.find()
      .populate("product", "name image category")
      .populate("renter", "name email")
      .populate("owner", "name email")
      .sort({ createdAt: -1 }).limit(500).lean();
    res.json({ rentals: await attachRentalPayments(rentals) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/demo-owner/rentals", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const demoOwner = await User.findOne({ email: DEMO_OWNER_EMAIL }).select("_id name email").lean();
    if (!demoOwner) return res.json({ owner: null, rentals: [] });
    const products = await Product.find({ owner: demoOwner._id }).select("_id").lean();
    const rentals = await Rental.find({ product: { $in: products.map((product) => product._id) } })
      .populate("product", "name image category")
      .populate("renter", "name email")
      .populate("owner", "name email")
      .sort({ createdAt: -1 }).limit(500).lean();
    res.json({ owner: demoOwner, rentals: await attachRentalPayments(rentals) });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/admin/rentals/:id/status", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!["approved", "declined"].includes(status)) return res.status(400).json({ error: "Choose approve or decline." });
    const rental = await Rental.findOne({ _id: req.params.id, status: "pending" });
    if (!rental) return res.status(404).json({ error: "Pending rental not found." });
    if (status === "approved") {
      const payment = await Payment.findOne({ rental: rental._id });
      if (!payment || (payment.mode === "demo" ? payment.status !== "pending" : payment.status !== "paid")) {
        return res.status(409).json({ error: "This rental is not ready to be approved." });
      }
      if (await reservationConflict(rental.product, rental.startDate, rental.endDate, rental._id)) {
        return res.status(409).json({ error: "Another booking overlaps these dates." });
      }
    } else {
      const payment = await Payment.findOne({ rental: rental._id, status: { $in: ["paid", "refund_required"] } });
      if (payment) {
        try {
          await refundCapturedPayment(payment, "Declined by admin");
        } catch (error) {
          payment.status = "refund_required";
          payment.failureReason = error.message.slice(0, 300);
          await payment.save();
          return res.status(502).json({ error: "The rental was not declined because its payment could not be refunded." });
        }
      }
      await Payment.updateOne(
        { rental: rental._id, mode: "demo", status: "pending" },
        { $set: { status: "cancelled", failureReason: "Rental request declined by admin." } },
      );
    }
    rental.status = status;
    await rental.save();
    await notifyUser(rental.renter, rental._id, status === "approved" ? "rental_accepted" : "rental_rejected",
      status === "approved" ? `Your request for booking ${rental.bookingId} was accepted. You can pay now.` : `Your request for booking ${rental.bookingId} was rejected.`);
    res.json({ rental });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Pending rental not found." });
    next(error);
  }
});

app.get("/api/admin/deliveries", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const rentals = await Rental.find({ status: { $in: ["confirmed", "approved"] } })
      .populate("product", "name image")
      .populate("renter", "name email")
      .populate("owner", "name email")
      .sort({ updatedAt: -1 }).limit(500).lean();
    res.json({ rentals });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/admin/deliveries/:id/status", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const transitions = {
      order_confirmed: "out_for_delivery",
      out_for_delivery: "delivered",
      delivered: "returned",
    };
    const rental = await Rental.findById(req.params.id);
    if (!rental) return res.status(404).json({ error: "Rental booking not found." });
    const expected = transitions[rental.deliveryStatus];
    if (!expected || req.body.status !== expected) {
      return res.status(409).json({ error: `Delivery status can only move to ${expected || "a valid next step"}.` });
    }
    if (rental.status !== "confirmed") return res.status(409).json({ error: "Only paid and confirmed bookings can be tracked." });
    rental.deliveryStatus = expected;
    await rental.save();
    const labels = {
      out_for_delivery: "Out for Delivery",
      delivered: "Delivered",
      returned: "Returned",
    };
    await notifyUser(rental.renter, rental._id, "delivery_update", `Your booking ${rental.bookingId} is ${labels[expected]}.`);
    res.json({ rental });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Rental booking not found." });
    next(error);
  }
});

app.get("/api/admin/payments", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const payments = await Payment.find()
      .populate("user", "name email")
      .populate("product", "name")
      .sort({ createdAt: -1 }).limit(500).lean();
    res.json({ payments });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/payments/:id/refund", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    if (!requireRazorpay(res)) return;
    const payment = await Payment.findById(req.params.id);
    if (!payment) return res.status(404).json({ error: "Payment not found." });
    if (payment.mode === "demo" || !["paid", "refund_required"].includes(payment.status)) {
      return res.status(409).json({ error: "Only paid or refund-required payments can be refunded." });
    }
    await refundCapturedPayment(payment, "Admin initiated refund");
    if (payment.rental) await Rental.updateOne({ _id: payment.rental, status: { $in: ["pending", "approved"] } }, { $set: { status: "declined" } });
    res.json({ payment: { id: payment.id, bookingId: payment.bookingId, status: payment.status } });
  } catch (error) {
    next(error);
  }
});
app.get("/api/products", async (req, res, next) => {
  try {
    const { q, category, subcategory, sort = "newest" } = req.query;
    const filter = { isActive: true, available: true };
    if (category && Object.prototype.hasOwnProperty.call(categories, category)) filter.category = category;
    if (subcategory) filter.subcategory = subcategory;
    if (q) {
      const escaped = String(q).trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [{ name: { $regex: escaped, $options: "i" } }, { description: { $regex: escaped, $options: "i" } }];
    }
    const sortOptions = { newest: { createdAt: -1 }, price_low: { pricePerDay: 1 }, price_high: { pricePerDay: -1 }, rating: { rating: -1 } };
    const products = await Product.find(filter).populate("owner", "name").sort(sortOptions[sort] || sortOptions.newest).limit(60).lean();
    res.json({ products });
  } catch (error) {
    next(error);
  }
});

app.get("/api/products/mine", requireAuth, requireUser, async (req, res, next) => {
  try {
    const products = await Product.find({ owner: req.user._id, isActive: true }).sort({ createdAt: -1 }).lean();
    res.json({ products });
  } catch (error) {
    next(error);
  }
});

app.get("/api/products/:id", async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, isActive: true }).populate("owner", "name");
    if (!product) return res.status(404).json({ error: "This listing could not be found." });
    res.json({ product });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "This listing could not be found." });
    next(error);
  }
});

app.post("/api/products", requireAuth, requireUser, async (req, res, next) => {
  try {
    const invalid = validateProduct(req.body, await categoryMapFromDatabase());
    if (invalid) return res.status(400).json({ error: invalid });
    if (req.body.available !== undefined && typeof req.body.available !== "boolean") {
      return res.status(400).json({ error: "available must be true or false." });
    }
    const { name, description, category, subcategory, pricePerDay, image } = req.body;
    const product = await Product.create({
      name, description, category, subcategory, pricePerDay, image: image || "", owner: req.user._id,
      ...(req.body.available === undefined ? {} : { available: req.body.available }),
    });
    res.status(201).json({ product });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/products/:id", requireAuth, requireUser, async (req, res, next) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, owner: req.userId, isActive: true });
    if (!product) return res.status(404).json({ error: "Listing not found or you do not own it." });
    const merged = { ...product.toObject(), ...req.body };
    const invalid = validateProduct(merged, await categoryMapFromDatabase());
    if (invalid) return res.status(400).json({ error: invalid });
    if (req.body.available !== undefined && typeof req.body.available !== "boolean") {
      return res.status(400).json({ error: "available must be true or false." });
    }
    ["name", "description", "category", "subcategory", "pricePerDay", "image", "available"].forEach((key) => {
      if (req.body[key] !== undefined) product[key] = req.body[key];
    });
    await product.save();
    res.json({ product });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Listing not found or you do not own it." });
    next(error);
  }
});

app.delete("/api/products/:id", requireAuth, requireUser, async (req, res, next) => {
  try {
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, owner: req.userId, isActive: true },
      { isActive: false },
      { returnDocument: "after" },
    );
    if (!product) return res.status(404).json({ error: "Listing not found or you do not own it." });
    res.json({ message: "Listing removed." });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Listing not found or you do not own it." });
    next(error);
  }
});

app.post("/api/payments/order", requireAuth, requireUser, async (req, res, next) => {
  try {
    if (!requireRazorpay(res)) return;
    const { productId, startDate, days, requestKey } = req.body;
    if (typeof requestKey !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(requestKey)) {
      return res.status(400).json({ error: "A valid checkout request key is required." });
    }
    const previousPayment = await Payment.findOne({ requestKey, user: req.userId });
    if (previousPayment) {
      const previousRental = await Rental.findById(previousPayment.rental);
      if (previousPayment.status !== "created" || !previousRental || previousRental.status !== "awaiting_payment" || previousRental.holdExpiresAt <= new Date()) {
        return res.status(409).json({ error: "This checkout attempt is no longer active. Start a new rental request." });
      }
      const previousProduct = await Product.findById(previousPayment.product);
      return res.status(200).json({
        bookingId: previousPayment.bookingId,
        orderId: previousPayment.razorpayOrderId,
        amount: previousPayment.amount,
        currency: previousPayment.currency,
        keyId: RAZORPAY_KEY_ID,
        productName: previousProduct?.name || "Rental item",
        pricePerDay: previousProduct?.pricePerDay || previousPayment.amount / (previousPayment.days * 100),
        days: previousPayment.days,
        startDate: previousPayment.startDate,
        endDate: previousPayment.endDate,
        holdExpiresAt: previousRental.holdExpiresAt,
      });
    }
    const dates = validDateAndDuration(startDate, days);
    if (!dates) return res.status(400).json({ error: "Choose a valid start date and a rental duration of 1–90 days." });
    const product = await Product.findOne({ _id: productId, isActive: true, available: true });
    if (!product) return res.status(404).json({ error: "This listing is not currently available." });
    if (String(product.owner) === req.userId) return res.status(400).json({ error: "You cannot rent your own listing." });
    const result = await withProductCheckoutLock(product._id, async (lockedProduct) => {
      if (await reservationConflict(lockedProduct._id, dates.start, dates.end)) {
        return res.status(409).json({ error: "This listing is already reserved for those dates." });
      }
      const amount = Math.round(lockedProduct.pricePerDay * dates.duration * 100);
      if (!Number.isSafeInteger(amount) || amount < 100) return res.status(400).json({ error: "This listing has an invalid rental price." });
      const bookingId = `RNTQ-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
      const order = await razorpay.orders.create({
        amount,
        currency: "INR",
        receipt: bookingId,
        notes: { bookingId, productId: String(lockedProduct._id), userId: req.userId },
      });
      const holdExpiresAt = new Date(Date.now() + PAYMENT_HOLD_MINUTES * 60 * 1000);
      let rental;
      try {
        rental = await Rental.create({
          bookingId,
          product: lockedProduct._id,
          renter: req.userId,
          owner: lockedProduct.owner,
          startDate: dates.start,
          endDate: dates.end,
          days: dates.duration,
          totalPrice: amount / 100,
          status: "awaiting_payment",
          holdExpiresAt,
        });
        await Payment.create({
          bookingId,
          requestKey,
          razorpayOrderId: order.id,
          user: req.userId,
          product: lockedProduct._id,
          owner: lockedProduct.owner,
          rental: rental._id,
          amount,
          currency: "INR",
          days: dates.duration,
          startDate: dates.start,
          endDate: dates.end,
          status: "created",
        });
      } catch (error) {
        if (rental) await Rental.updateOne({ _id: rental._id }, { $set: { status: "cancelled" } });
        if (error.code === 11000) {
          const existingPayment = await Payment.findOne({ requestKey, user: req.userId });
          const existingRental = existingPayment && await Rental.findById(existingPayment.rental);
          const existingProduct = existingPayment && await Product.findById(existingPayment.product);
          if (existingPayment && existingRental?.status === "awaiting_payment" && existingRental.holdExpiresAt > new Date()) {
            return res.status(200).json({
              bookingId: existingPayment.bookingId,
              orderId: existingPayment.razorpayOrderId,
              amount: existingPayment.amount,
              currency: existingPayment.currency,
              keyId: RAZORPAY_KEY_ID,
              productName: existingProduct?.name || "Rental item",
              pricePerDay: existingProduct?.pricePerDay || existingPayment.amount / (existingPayment.days * 100),
              days: existingPayment.days,
              startDate: existingPayment.startDate,
              endDate: existingPayment.endDate,
              holdExpiresAt: existingRental.holdExpiresAt,
            });
          }
        }
        throw error;
      }
      return res.status(201).json({
        bookingId,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: RAZORPAY_KEY_ID,
        productName: lockedProduct.name,
        pricePerDay: lockedProduct.pricePerDay,
        days: dates.duration,
        startDate: dates.start,
        endDate: dates.end,
        holdExpiresAt,
      });
    });
    if (!result) return res.status(409).json({ error: "Another checkout is reserving this listing. Please retry shortly." });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "This listing could not be found." });
    next(error);
  }
});

app.post("/api/payments/verify", requireAuth, requireUser, async (req, res, next) => {
  let payment;
  try {
    if (!requireRazorpay(res)) return;
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
    if (![orderId, paymentId, signature].every((value) => typeof value === "string" && value.length > 0) || !/^[a-f0-9]{64}$/i.test(signature)) {
      return res.status(400).json({ error: "Payment verification details are invalid." });
    }
    payment = await Payment.findOne({ razorpayOrderId: orderId, user: req.userId }).select("+razorpaySignature");
    if (!payment) return res.status(404).json({ error: "Payment order not found." });
    if (payment.status === "verifying" && payment.updatedAt < new Date(Date.now() - 2 * 60 * 1000)) {
      payment = await Payment.findOneAndUpdate(
        { _id: payment._id, status: "verifying", updatedAt: { $lt: new Date(Date.now() - 2 * 60 * 1000) } },
        { $set: { status: "created" } },
        { returnDocument: "after" },
      );
      if (!payment) return res.status(409).json({ error: "This payment is already being processed." });
    }
    if (payment.status === "paid") {
      if (payment.razorpayPaymentId !== paymentId) return res.status(409).json({ error: "This booking was already paid using a different payment." });
      await Rental.updateOne({ _id: payment.rental, status: "awaiting_payment" }, { $set: { status: "pending" } });
      return res.json({ bookingId: payment.bookingId, paymentStatus: "paid", rentalStatus: "pending", alreadyProcessed: true });
    }
    if (payment.status !== "created") return res.status(409).json({ error: "This payment is already being processed or is no longer payable." });

    const expected = crypto.createHmac("sha256", RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest();
    const provided = Buffer.from(signature, "hex");
    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
      return res.status(400).json({ error: "The payment signature could not be verified." });
    }
    const lock = await Payment.findOneAndUpdate(
      { _id: payment._id, status: "created" },
      { $set: { status: "verifying" } },
      { returnDocument: "after" },
    );
    if (!lock) return res.status(409).json({ error: "This payment is already being processed." });
    payment = lock;

    let gatewayPayment;
    try {
      gatewayPayment = await razorpay.payments.fetch(paymentId);
    } catch (error) {
      await Payment.updateOne({ _id: payment._id, status: "verifying" }, { $set: { status: "created" } });
      return res.status(502).json({ error: "Could not verify the payment with Razorpay. Please retry." });
    }
    if (gatewayPayment.order_id !== orderId || gatewayPayment.amount !== payment.amount || gatewayPayment.currency !== payment.currency) {
      await Payment.updateOne({ _id: payment._id, status: "verifying" }, { $set: { status: "created" } });
      return res.status(400).json({ error: "The Razorpay payment does not match this rental order." });
    }
    if (gatewayPayment.status === "authorized") {
      try {
        gatewayPayment = await razorpay.payments.capture(paymentId, payment.amount, payment.currency);
      } catch (error) {
        await Payment.updateOne({ _id: payment._id, status: "verifying" }, { $set: { status: "created" } });
        return res.status(502).json({ error: "Razorpay authorized the payment but capture failed. Please retry verification." });
      }
    }
    if (gatewayPayment.status !== "captured") {
      const failed = gatewayPayment.status === "failed";
      await Payment.updateOne(
        { _id: payment._id, status: "verifying" },
        { $set: { status: failed ? "failed" : "created", ...(failed ? { failureReason: "Razorpay reported a failed payment." } : {}) } },
      );
      if (failed) await Rental.updateOne({ _id: payment.rental, status: "awaiting_payment" }, { $set: { status: "cancelled" } });
      return res.status(402).json({ error: "Razorpay has not captured this payment." });
    }

    const rental = await Rental.findOne({ _id: payment.rental, status: "awaiting_payment" });
    const expired = !rental || !rental.holdExpiresAt || rental.holdExpiresAt <= new Date();
    const conflict = rental && await reservationConflict(rental.product, rental.startDate, rental.endDate, rental._id);
    if (expired || conflict) {
      payment.razorpayPaymentId = paymentId;
      payment.razorpaySignature = signature;
      payment.status = "paid";
      payment.verifiedAt = new Date();
      await payment.save();
      if (rental) await Rental.updateOne({ _id: rental._id, status: "awaiting_payment" }, { $set: { status: "cancelled" } });
      try {
        await refundCapturedPayment(payment, expired ? "Payment arrived after the reservation hold expired" : "Rental dates were no longer available");
      } catch (refundError) {
        payment.status = "refund_required";
        payment.failureReason = refundError.message.slice(0, 300);
        await payment.save();
        return res.status(502).json({ error: `Payment was received but an automatic refund failed. Contact support with booking ID ${payment.bookingId}.` });
      }
      return res.status(409).json({ error: "The rental dates are no longer available. Your test payment has been refunded." });
    }

    payment.razorpayPaymentId = paymentId;
    payment.razorpaySignature = signature;
    payment.status = "paid";
    payment.verifiedAt = new Date();
    await payment.save();
    const confirmedHold = await Rental.findOneAndUpdate(
      { _id: rental._id, status: "awaiting_payment" },
      { $set: { status: "pending", holdExpiresAt: null } },
      { returnDocument: "after" },
    );
    if (!confirmedHold) {
      try {
        await refundCapturedPayment(payment, "Rental hold could not be confirmed");
      } catch (refundError) {
        payment.status = "refund_required";
        payment.failureReason = refundError.message.slice(0, 300);
        await payment.save();
      }
      return res.status(409).json({ error: "The rental could not be confirmed. Check Payment History for the refund status." });
    }
    res.json({ bookingId: payment.bookingId, paymentStatus: "paid", rentalStatus: "pending" });
  } catch (error) {
    if (payment && payment.status === "verifying") {
      await Payment.updateOne({ _id: payment._id, status: "verifying" }, { $set: { status: "created" } })
        .catch((resetError) => console.error("Could not release the payment verification lock:", resetError.message));
    }
    next(error);
  }
});

app.post("/api/payments/orders/:orderId/close", requireAuth, requireUser, async (req, res, next) => {
  try {
    const { status, reason } = req.body;
    if (!["failed", "cancelled"].includes(status)) return res.status(400).json({ error: "Payment status must be failed or cancelled." });
    const payment = await Payment.findOne({ razorpayOrderId: req.params.orderId, user: req.userId });
    if (!payment) return res.status(404).json({ error: "Payment order not found." });
    if (["failed", "cancelled"].includes(payment.status)) return res.json({ status: payment.status });
    if (payment.status !== "created") return res.status(409).json({ error: "A verified or processing payment cannot be cancelled." });
    if (!requireRazorpay(res)) return;
    let orderPayments;
    try {
      orderPayments = await razorpay.orders.fetchPayments(req.params.orderId);
    } catch (error) {
      return res.status(502).json({ error: "Could not confirm payment state with Razorpay. The reservation was left unchanged." });
    }
    if ((orderPayments.items || []).some((item) => item.status !== "failed")) {
      return res.status(409).json({ error: "Razorpay still has a payment attempt for this order. Retry verification instead of cancelling." });
    }
    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: "created" },
      { $set: { status, failureReason: String(reason || status).slice(0, 300) } },
      { returnDocument: "after" },
    );
    if (!updated) return res.status(409).json({ error: "This payment is already being processed." });
    await Rental.updateOne({ _id: payment.rental, status: "awaiting_payment" }, { $set: { status: "cancelled" } });
    res.json({ status: updated.status });
  } catch (error) {
    next(error);
  }
});

app.get("/api/payments/mine", requireAuth, requireUser, async (req, res, next) => {
  try {
    const payments = await Payment.find({ user: req.userId })
      .populate("product", "name image")
      .sort({ createdAt: -1 }).limit(200).lean();
    res.json({ payments });
  } catch (error) {
    next(error);
  }
});

app.post("/api/rentals", requireAuth, requireUser, async (req, res, next) => {
  try {
    const { productId, startDate, days, requestKey, deliveryAddress } = req.body;
    if (typeof requestKey !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(requestKey)) {
      return res.status(400).json({ error: "A valid rental request key is required." });
    }
    const addressError = validateDeliveryAddress(deliveryAddress);
    if (addressError) return res.status(400).json({ error: addressError });
    const previousPayment = await Payment.findOne({ requestKey, user: req.userId, mode: "demo" });
    if (previousPayment) {
      const previousRental = await Rental.findById(previousPayment.rental);
      if (previousRental) return res.status(200).json({ rental: previousRental, bookingId: previousPayment.bookingId });
    }
    const dates = validDateAndDuration(startDate, days);
    if (!dates) return res.status(400).json({ error: "Choose a valid start date and a rental duration of 1–90 days." });
    const product = await Product.findOne({ _id: productId, isActive: true, available: true });
    if (!product) return res.status(404).json({ error: "This listing is not currently available." });
    if (String(product.owner) === req.userId) return res.status(400).json({ error: "You cannot rent your own listing." });

    const result = await withProductCheckoutLock(product._id, async (lockedProduct) => {
      if (await reservationConflict(lockedProduct._id, dates.start, dates.end)) {
        return res.status(409).json({ error: "This listing is already requested for those dates." });
      }
      const amount = Math.round(lockedProduct.pricePerDay * dates.duration * 100);
      if (!Number.isSafeInteger(amount) || amount < 100) return res.status(400).json({ error: "This listing has an invalid rental price." });
      const bookingId = `RNTQ-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
      let rental;
      try {
        rental = await Rental.create({
          bookingId,
          product: lockedProduct._id,
          renter: req.user._id,
          owner: lockedProduct.owner,
          startDate: dates.start,
          endDate: dates.end,
          days: dates.duration,
          totalPrice: amount / 100,
          status: "pending",
          deliveryAddress: Object.fromEntries(
            ["fullName", "phone", "houseNumber", "street", "city", "state", "pincode"]
              .map((field) => [field, deliveryAddress[field].trim()]),
          ),
        });
        await Payment.create({
          bookingId,
          requestKey,
          // Keep the legacy unique order field populated with a synthetic ID; no gateway is called.
          razorpayOrderId: `DEMO-${bookingId}`,
          user: req.user._id,
          product: lockedProduct._id,
          owner: lockedProduct.owner,
          rental: rental._id,
          amount,
          currency: "INR",
          days: dates.duration,
          startDate: dates.start,
          endDate: dates.end,
          mode: "demo",
          status: "pending",
        });
      } catch (error) {
        if (rental) await Rental.updateOne({ _id: rental._id }, { $set: { status: "cancelled" } });
        if (error.code === 11000) {
          const existingPayment = await Payment.findOne({ requestKey, user: req.userId, mode: "demo" });
          const existingRental = existingPayment && await Rental.findById(existingPayment.rental);
          if (existingRental) return res.status(200).json({ rental: existingRental, bookingId: existingPayment.bookingId });
        }
        throw error;
      }
      await notifyUser(lockedProduct.owner, rental._id, "rental_request", `New rental request for ${lockedProduct.name}.`);
      return res.status(201).json({ rental, bookingId, totalPrice: amount / 100 });
    });
    if (!result) return res.status(409).json({ error: "Another request is being submitted for this listing. Please retry shortly." });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "This listing could not be found." });
    next(error);
  }
});

app.post("/api/payments/demo/confirm", requireAuth, requireUser, async (req, res, next) => {
  try {
    const { rentalId, paymentMethod } = req.body;
    if (!["UPI", "Card", "Net Banking"].includes(paymentMethod)) {
      return res.status(400).json({ error: "Choose UPI, Card, or Net Banking for the demo payment." });
    }
    const payment = await Payment.findOne({ rental: rentalId, user: req.userId, mode: "demo" });
    if (!payment) return res.status(404).json({ error: "Demo payment record not found." });
    if (payment.status === "paid") {
      let confirmedRental = await Rental.findOne({ _id: payment.rental, status: "confirmed" });
      if (!confirmedRental) {
        confirmedRental = await Rental.findOneAndUpdate(
          { _id: payment.rental, renter: req.userId, status: "approved" },
          { $set: { status: "confirmed" } },
          { returnDocument: "after" },
        );
      }
      if (confirmedRental) return res.json({
        bookingId: payment.bookingId,
        paymentStatus: "paid",
        rentalStatus: "confirmed",
        demoPaymentId: payment.demoPaymentId,
        alreadyProcessed: true,
      });
    }
    const rental = await Rental.findOne({ _id: payment.rental, renter: req.userId, status: "approved" });
    if (!rental) return res.status(409).json({ error: "The owner must accept this request before payment." });
    if (payment.status !== "pending") return res.status(409).json({ error: "This demo payment is no longer payable." });

    const demoPaymentId = `DEMO-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
    const paid = await Payment.findOneAndUpdate(
      { _id: payment._id, status: "pending", mode: "demo" },
      { $set: { status: "paid", paymentMethod, demoPaymentId, verifiedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!paid) return res.status(409).json({ error: "This demo payment has already been processed." });
    const confirmedRental = await Rental.findOneAndUpdate(
      { _id: rental._id, status: "approved" },
      { $set: { status: "confirmed" } },
      { returnDocument: "after" },
    );
    if (!confirmedRental) {
      await Payment.updateOne(
        { _id: paid._id, status: "paid", demoPaymentId },
        { $set: { status: "pending" }, $unset: { paymentMethod: "", demoPaymentId: "", verifiedAt: "" } },
      );
      return res.status(409).json({ error: "The booking could not be confirmed. Please retry the demo payment." });
    }
    await notifyUser(confirmedRental.owner, confirmedRental._id, "payment_received", `Demo payment received for booking ${paid.bookingId}.`);
    res.json({ bookingId: paid.bookingId, paymentStatus: "paid", rentalStatus: "confirmed", demoPaymentId });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Rental request not found." });
    next(error);
  }
});

app.get("/api/rentals/mine", requireAuth, requireUser, async (req, res, next) => {
  try {
    const rentals = await Rental.find({ renter: req.userId }).populate("product", "name image category").populate("owner", "name").sort({ createdAt: -1 }).lean();
    res.json({ rentals: await attachRentalPayments(rentals) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/rentals/requests", requireAuth, requireUser, async (req, res, next) => {
  try {
    const rentals = await Rental.find({ owner: req.userId }).populate("product", "name image category").populate("renter", "name email").sort({ createdAt: -1 }).lean();
    res.json({ rentals: await attachRentalPayments(rentals) });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/rentals/:id/status", requireAuth, requireUser, async (req, res, next) => {
  try {
    const { status } = req.body;
    if (status === "cancelled") {
      const rental = await Rental.findOne({ _id: req.params.id, renter: req.userId, status: "pending" });
      if (!rental) return res.status(404).json({ error: "Pending rental request not found." });
      rental.status = "cancelled";
      await rental.save();
      await Payment.updateOne({ rental: rental._id, mode: "demo", status: "pending" }, { $set: { status: "cancelled", failureReason: "Cancelled by renter." } });
      await notifyUser(rental.owner, rental._id, "rental_cancelled", `A renter cancelled booking ${rental.bookingId}.`);
      return res.json({ rental });
    }
    if (!["approved", "declined"].includes(status)) return res.status(400).json({ error: "Choose approve, decline, or cancel your pending request." });
    const rental = await Rental.findOne({ _id: req.params.id, owner: req.userId, status: "pending" });
    if (!rental) return res.status(404).json({ error: "Pending rental request not found." });
    if (status === "approved") {
      const payment = await Payment.findOne({ rental: rental._id });
      if (!payment || (payment.mode === "demo" ? payment.status !== "pending" : payment.status !== "paid")) {
        return res.status(409).json({ error: "This rental is not ready to be approved." });
      }
      const conflict = await reservationConflict(rental.product, rental.startDate, rental.endDate, rental._id);
      if (conflict) return res.status(409).json({ error: "Another request has already been approved for these dates." });
    } else {
      const payment = await Payment.findOne({ rental: rental._id, status: { $in: ["paid", "refund_required"] } });
      if (payment) {
        if (!requireRazorpay(res)) return;
        try {
          await refundCapturedPayment(payment, "Declined by listing owner");
        } catch (error) {
          payment.status = "refund_required";
          payment.failureReason = error.message.slice(0, 300);
          await payment.save();
          return res.status(502).json({ error: "The rental was not declined because its payment could not be refunded. Contact support." });
        }
      }
      await Payment.updateOne(
        { rental: rental._id, mode: "demo", status: "pending" },
        { $set: { status: "cancelled", failureReason: "Rental request declined by listing owner." } },
      );
    }
    rental.status = status;
    await rental.save();
    await notifyUser(rental.renter, rental._id, status === "approved" ? "rental_accepted" : "rental_rejected",
      status === "approved" ? `Your request for booking ${rental.bookingId} was accepted. You can pay now.` : `Your request for booking ${rental.bookingId} was rejected.`);
    res.json({ rental });
  } catch (error) {
    if (error.name === "CastError") return res.status(404).json({ error: "Pending rental request not found." });
    next(error);
  }
});

app.get("/api/health", (req, res) => res.json({ status: "ok", database: mongoose.connection.readyState === 1 ? "connected" : "disconnected" }));

app.get("/admin", requireAdminPage);

app.use("/api", (req, res) => res.status(404).json({ error: "API endpoint not found." }));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  if (error.type === "entity.too.large") return res.status(413).json({ error: "Image must be 5 MB or smaller." });
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must be set to a random secret of at least 32 characters.");
}
if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI must be set.");
if (RAZORPAY_KEY_ID && !RAZORPAY_KEY_ID.startsWith("rzp_test_")) {
  throw new Error("RENTIQUE only accepts Razorpay TEST keys (rzp_test_...). Live keys are not permitted.");
}

mongoose.connect(process.env.MONGODB_URI)
  .then(async () => {
    await initializeCategories();
    await initializeAdminAccount();
    app.listen(PORT, () => console.log(`RENTIQUE is ready at http://localhost:${PORT}`));
  })
  .catch((error) => {
    console.error("RENTIQUE startup failed:", error.message);
    process.exitCode = 1;
    mongoose.disconnect().catch((disconnectError) => console.error("Could not close MongoDB connection:", disconnectError.message));
  });
