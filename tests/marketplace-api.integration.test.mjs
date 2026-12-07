import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const __dirname = dirname(fileURLToPath(import.meta.url));
const User = require("../models/User");
const Product = require("../models/Product");
const Rental = require("../models/Rental");
const Payment = require("../models/Payment");

require("dotenv").config({ path: join(__dirname, "..", ".env") });

const enabled = process.env.RENTIQUE_RUN_INTEGRATION === "true";
const describeIntegration = enabled ? describe : describe.skip;
let serverProcess;
let serverPort;
let testDatabaseUri;
let adminToken;
let ownerToken;
let renterToken;

async function availablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function api(url, token, options = {}) {
  const response = await fetch(`http://127.0.0.1:${serverPort}${url}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body, headers: response.headers };
}

async function waitForServer() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) throw new Error("RENTIQUE test server exited before becoming ready.");
    try {
      const response = await fetch(`http://127.0.0.1:${serverPort}/api/health`);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error("RENTIQUE test server did not start in time.");
}

describeIntegration("RENTIQUE marketplace API integration", () => {
  beforeAll(async () => {
    if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required for integration tests.");
    const databaseUrl = new URL(process.env.MONGODB_URI);
    databaseUrl.pathname = `/rentique_test_${process.pid}_${Date.now()}`;
    testDatabaseUri = databaseUrl.toString();
    await mongoose.connect(testDatabaseUri);
    serverPort = await availablePort();
    serverProcess = spawn(process.execPath, [join(__dirname, "..", "server.js")], {
      cwd: join(__dirname, ".."),
      env: {
        ...process.env,
        MONGODB_URI: testDatabaseUri,
        JWT_SECRET: crypto.randomBytes(48).toString("hex"),
        ADMIN_EMAIL: "",
        ADMIN_PASSWORD: "",
        PORT: String(serverPort),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await waitForServer();
    const seedRun = spawnSync(process.execPath, [join(__dirname, "..", "seed.js")], {
      cwd: join(__dirname, ".."),
      env: { ...process.env, MONGODB_URI: testDatabaseUri },
      encoding: "utf8",
    });
    if (seedRun.status !== 0) throw new Error(`Repeat-safe seed failed: ${seedRun.stderr || seedRun.stdout}`);
    const seededCount = await Product.countDocuments();
    const seedOwner = await User.findOne({ email: "hello@rentique.local" });
    expect(await Product.exists({ owner: seedOwner._id, name: "Wireless Studio Headphones", image: /photo-1505740420928-5e560c06d30e/ })).toBeTruthy();
    expect(await Product.aggregate([
      { $match: { owner: seedOwner._id } },
      { $group: { _id: "$image", count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ])).toEqual([]);
    const secondSeed = spawnSync(process.execPath, [join(__dirname, "..", "seed.js")], {
      cwd: join(__dirname, ".."),
      env: { ...process.env, MONGODB_URI: testDatabaseUri },
      encoding: "utf8",
    });
    if (secondSeed.status !== 0) throw new Error(`Second seed run failed: ${secondSeed.stderr || secondSeed.stdout}`);
    expect(await Product.countDocuments()).toBe(seededCount);
    for (const category of ["Furniture", "Electronics", "Fashion", "Books", "Sports Equipment", "Musical Instruments", "Rooms & Properties", "Event Supplies", "Home Appliances"]) {
      expect(await Product.countDocuments({ category, isActive: true, available: true })).toBeGreaterThanOrEqual(8);
    }
    const salt = crypto.randomBytes(16).toString("hex");
    const password = "IntegrationAdminPass!74";
    const passwordHash = await new Promise((resolve, reject) => {
      crypto.scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key.toString("hex")));
    });
    await User.create({ name: "Test Administrator", email: "integration-admin@rentique.test", salt, passwordHash, role: "admin" });
    const login = await api("/api/auth/login", null, {
      method: "POST",
      body: JSON.stringify({ email: "integration-admin@rentique.test", password }),
    });
    expect(login.status).toBe(200);
    adminToken = login.body.token;
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    const adminPage = await fetch(`http://127.0.0.1:${serverPort}/admin`, { headers: { Cookie: cookie } });
    expect(adminPage.status).toBe(200);
  }, 30000);

  afterAll(async () => {
    if (serverProcess && serverProcess.exitCode === null) {
      serverProcess.kill();
      await new Promise((resolve) => serverProcess.once("exit", resolve));
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }, 30000);

  it("supports signup, listing ownership, requests, cancellation, approval, demo payment, tracking, and dashboards", async () => {
    const password = "RentiqueUserPass!74";
    const ownerRegistration = await api("/api/auth/register", null, {
      method: "POST",
      body: JSON.stringify({ name: "Marketplace Owner", email: "owner@rentique.test", password }),
    });
    const renterRegistration = await api("/api/auth/register", null, {
      method: "POST",
      body: JSON.stringify({ name: "Marketplace Renter", email: "renter@rentique.test", password }),
    });
    expect(ownerRegistration.status).toBe(201);
    expect(renterRegistration.status).toBe(201);
    ownerToken = ownerRegistration.body.token;
    renterToken = renterRegistration.body.token;

    const ownerLogin = await api("/api/auth/login", null, {
      method: "POST",
      body: JSON.stringify({ email: "owner@rentique.test", password }),
    });
    expect(ownerLogin.status).toBe(200);
    ownerToken = ownerLogin.body.token;
    expect((await api("/api/auth/me", renterToken)).body.user.email).toBe("renter@rentique.test");

    const listing = await api("/api/products", ownerToken, {
      method: "POST",
      body: JSON.stringify({
        name: "Integration Test Rental Item",
        description: "A carefully maintained rental item for marketplace flow testing.",
        category: "Furniture",
        subcategory: "Chairs",
        pricePerDay: 250,
        image: "https://images.unsplash.com/photo-1503602642458-232111445657",
      }),
    });
    expect(listing.status).toBe(201);
    const listingId = listing.body.product._id;
    const edit = await api(`/api/products/${listingId}`, ownerToken, {
      method: "PATCH",
      body: JSON.stringify({ pricePerDay: 275, available: false }),
    });
    expect(edit.status).toBe(200);
    expect(edit.body.product.pricePerDay).toBe(275);
    await api(`/api/products/${listingId}`, ownerToken, {
      method: "PATCH",
      body: JSON.stringify({ available: true }),
    });
    const forbiddenEdit = await api(`/api/products/${listingId}`, renterToken, {
      method: "PATCH",
      body: JSON.stringify({ pricePerDay: 1 }),
    });
    expect(forbiddenEdit.status).toBe(404);

    const address = {
      fullName: "Marketplace Renter",
      phone: "+91 9876543210",
      houseNumber: "12A",
      street: "Museum Road",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560001",
    };
    const startDate = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const cancelled = await api("/api/rentals", renterToken, {
      method: "POST",
      body: JSON.stringify({
        productId: listingId,
        startDate: startDate(3),
        days: 1,
        requestKey: crypto.randomUUID(),
        deliveryAddress: address,
      }),
    });
    expect(cancelled.status).toBe(201);
    const cancelResult = await api(`/api/rentals/${cancelled.body.rental._id}/status`, renterToken, {
      method: "PATCH",
      body: JSON.stringify({ status: "cancelled" }),
    });
    expect(cancelResult.body.rental.status).toBe("cancelled");

    const request = await api("/api/rentals", renterToken, {
      method: "POST",
      body: JSON.stringify({
        productId: listingId,
        startDate: startDate(6),
        days: 2,
        requestKey: crypto.randomUUID(),
        deliveryAddress: address,
      }),
    });
    expect(request.status).toBe(201);
    const ownerRequests = await api("/api/rentals/requests", ownerToken);
    expect(ownerRequests.body.rentals[0].deliveryAddress.pincode).toBe(address.pincode);

    const accepted = await api(`/api/rentals/${request.body.rental._id}/status`, ownerToken, {
      method: "PATCH",
      body: JSON.stringify({ status: "approved" }),
    });
    expect(accepted.body.rental.status).toBe("approved");
    const paid = await api("/api/payments/demo/confirm", renterToken, {
      method: "POST",
      body: JSON.stringify({ rentalId: request.body.rental._id, paymentMethod: "UPI" }),
    });
    expect(paid.status).toBe(200);
    expect(paid.body.rentalStatus).toBe("confirmed");

    const adminOverview = await api("/api/admin/overview", adminToken);
    expect(adminOverview.status).toBe(200);
    expect(adminOverview.body.stats.users).toBe(3);
    expect((await api("/api/admin/users", adminToken)).status).toBe(200);
    expect((await api("/api/admin/products", adminToken)).status).toBe(200);
    expect((await api("/api/admin/rentals", adminToken)).status).toBe(200);
    const demoOwner = await api("/api/admin/demo-owner/rentals", adminToken);
    expect(demoOwner.status).toBe(200);
    expect(demoOwner.body.owner.email).toBe("hello@rentique.local");
    expect((await api("/api/admin/payments", adminToken)).status).toBe(200);
    expect((await api("/api/admin/deliveries", adminToken)).body.rentals.length).toBe(1);
    expect((await api("/api/admin/overview", ownerToken)).status).toBe(403);
    const createdCategory = await api("/api/admin/categories", adminToken, {
      method: "POST",
      body: JSON.stringify({ name: "Integration Event Category", subcategories: ["Small events"] }),
    });
    expect(createdCategory.status).toBe(201);
    const categoryEdit = await api(`/api/admin/categories/${createdCategory.body.category._id}`, adminToken, {
      method: "PATCH",
      body: JSON.stringify({ subcategories: ["Edited small events"], note: "Updated from integration test" }),
    });
    expect(categoryEdit.status).toBe(200);
    expect(categoryEdit.body.category.subcategories).toEqual(["Edited small events"]);
    expect((await api(`/api/admin/categories/${createdCategory.body.category._id}`, adminToken, {
      method: "PATCH",
      body: JSON.stringify({ isActive: false }),
    })).status).toBe(200);

    const trackingSteps = ["out_for_delivery", "delivered", "returned"];
    for (const status of trackingSteps) {
      const update = await api(`/api/admin/deliveries/${request.body.rental._id}/status`, adminToken, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      expect(update.status).toBe(200);
      expect(update.body.rental.deliveryStatus).toBe(status);
    }
    const renterDashboard = await api("/api/dashboard/overview", renterToken);
    expect(renterDashboard.status).toBe(200);
    expect(renterDashboard.body.stats.activeRentals).toBe(0);
    expect((await api("/api/notifications/mine", renterToken)).body.notifications.length).toBeGreaterThan(0);
    expect((await api("/api/payments/mine", renterToken)).body.payments[0].paymentMethod).toBe("UPI");
    const privateDataDenied = await api("/api/dashboard/overview", adminToken);
    expect(privateDataDenied.status).toBe(403);

    const categories = await api("/api/admin/categories", adminToken);
    expect(categories.status).toBe(200);
    expect(categories.body.categories.some((category) => category.name === "Home Appliances")).toBe(true);
    const profile = await api("/api/users/me", renterToken, {
      method: "PATCH",
      body: JSON.stringify({ phone: "+91 9876543210", address: { houseNumber: "12A", street: "Museum Road", city: "Bengaluru", state: "Karnataka", pincode: "560001" } }),
    });
    expect(profile.status).toBe(200);
    expect((await api(`/api/products/${listingId}`, renterToken, {
      method: "DELETE",
    })).status).toBe(404);
    const rentalHistoryBeforeDelete = await Rental.countDocuments({ product: listingId });
    const paymentHistoryBeforeDelete = await Payment.countDocuments({ product: listingId });
    const listingUpdate = await api(`/api/admin/products/${listingId}`, adminToken, {
      method: "PATCH",
      body: JSON.stringify({
        name: "Integration Headphones Edited",
        description: "Updated admin description for listing management verification.",
        category: "Electronics",
        subcategory: "Headphones",
        pricePerDay: 325,
        available: false,
        image: "https://images.unsplash.com/photo-1506976785307-8732e854ad03",
      }),
    });
    expect(listingUpdate.status).toBe(200);
    expect(listingUpdate.body.product).toMatchObject({
      name: "Integration Headphones Edited",
      description: "Updated admin description for listing management verification.",
      category: "Electronics",
      subcategory: "Headphones",
      pricePerDay: 325,
      available: false,
    });
    expect((await Product.findById(listingId)).image).toBe("https://images.unsplash.com/photo-1506976785307-8732e854ad03");
    const invalidImageUrl = await api(`/api/admin/products/${listingId}`, adminToken, {
      method: "PATCH",
      body: JSON.stringify({ image: "javascript:alert(1)" }),
    });
    expect(invalidImageUrl.status).toBe(400);
    const ownerUploadDenied = await api(`/api/admin/products/${listingId}/image`, ownerToken, {
      method: "POST",
      body: Buffer.from("not an image"),
      headers: { "Content-Type": "image/png" },
    });
    expect(ownerUploadDenied.status).toBe(403);
    const invalidUpload = await api(`/api/admin/products/${listingId}/image`, adminToken, {
      method: "POST",
      body: Buffer.from("not an image"),
      headers: { "Content-Type": "image/png" },
    });
    expect(invalidUpload.status).toBe(400);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r5sAAAAASUVORK5CYII=", "base64");
    const uploaded = await api(`/api/admin/products/${listingId}/image`, adminToken, {
      method: "POST",
      body: png,
      headers: { "Content-Type": "image/png" },
    });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.product.image).toMatch(/^\/api\/images\/[a-f0-9]{24}$/);
    expect((await Product.findById(listingId)).image).toBe(uploaded.body.product.image);
    const downloadedImage = await fetch(`http://127.0.0.1:${serverPort}${uploaded.body.product.image}`);
    expect(downloadedImage.status).toBe(200);
    expect(downloadedImage.headers.get("content-type")).toContain("image/png");
    expect(Buffer.from(await downloadedImage.arrayBuffer())).toEqual(png);
    const availableListing = await api(`/api/admin/products/${listingId}`, adminToken, {
      method: "PATCH",
      body: JSON.stringify({ available: true }),
    });
    expect(availableListing.status).toBe(200);
    const marketplaceProducts = await api("/api/products?category=Electronics");
    expect(marketplaceProducts.body.products.some((product) => product._id === listingId
      && product.name === "Integration Headphones Edited"
      && product.image === uploaded.body.product.image)).toBe(true);
    const deleted = await api(`/api/admin/products/${listingId}`, adminToken, { method: "DELETE" });
    expect(deleted.status).toBe(200);
    expect((await Product.findById(listingId)).isActive).toBe(false);
    expect(await Rental.countDocuments({ product: listingId })).toBe(rentalHistoryBeforeDelete);
    expect(await Payment.countDocuments({ product: listingId })).toBe(paymentHistoryBeforeDelete);
    expect((await api(`/api/products/${listingId}`, renterToken)).status).toBe(404);
    const unauthorizedDelete = await api(`/api/admin/products/${listingId}`, ownerToken, { method: "DELETE" });
    expect(unauthorizedDelete.status).toBe(403);
    const ownerListing = await api("/api/products", ownerToken, {
      method: "POST",
      body: JSON.stringify({
        name: "Owner Delete Test Listing",
        description: "A separate listing for owner removal permission verification.",
        category: "Furniture",
        subcategory: "Chairs",
        pricePerDay: 180,
        image: "https://images.unsplash.com/photo-1503602642458-232111445657",
      }),
    });
    expect(ownerListing.status).toBe(201);
    expect((await api(`/api/products/${ownerListing.body.product._id}`, ownerToken, { method: "DELETE" })).status).toBe(200);
  }, 60000);
});
