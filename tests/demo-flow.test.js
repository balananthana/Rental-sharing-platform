import { describe, expect, it } from "vitest";
import mongoose from "mongoose";
import Payment from "../models/Payment.js";
import Rental from "../models/Rental.js";

const objectId = () => new mongoose.Types.ObjectId();

function demoPayment(status, paymentMethod) {
  const bookingId = `RNTQ-${objectId().toString()}`;
  const startDate = new Date();
  const endDate = new Date(startDate.getTime() + 2 * 24 * 60 * 60 * 1000);
  return new Payment({
    bookingId,
    razorpayOrderId: `DEMO-${bookingId}`,
    user: objectId(),
    product: objectId(),
    owner: objectId(),
    rental: objectId(),
    amount: 5000,
    currency: "INR",
    days: 2,
    startDate,
    endDate,
    mode: "demo",
    status,
    ...(paymentMethod ? { paymentMethod, demoPaymentId: `DEMO-${objectId()}` } : {}),
  });
}

describe("DEMO MODE rental payment records", () => {
  it("allows a payment record to remain pending before owner acceptance", async () => {
    await expect(demoPayment("pending").validate()).resolves.toBeUndefined();
  });

  it.each(["UPI", "Card", "Net Banking"])("records a paid demo payment using %s", async (paymentMethod) => {
    const payment = demoPayment("paid", paymentMethod);
    await expect(payment.validate()).resolves.toBeUndefined();
    expect(payment.mode).toBe("demo");
    expect(payment.paymentMethod).toBe(paymentMethod);
    expect(payment.demoPaymentId).toMatch(/^DEMO-/);
  });

  it("allows the booking to be marked confirmed after payment", async () => {
    const startDate = new Date();
    const rental = new Rental({
      product: objectId(),
      renter: objectId(),
      owner: objectId(),
      startDate,
      endDate: new Date(startDate.getTime() + 2 * 24 * 60 * 60 * 1000),
      days: 2,
      totalPrice: 50,
      status: "confirmed",
    });
    await expect(rental.validate()).resolves.toBeUndefined();
  });
});
