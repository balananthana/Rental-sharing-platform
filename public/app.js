const state = {
  token: localStorage.getItem("rentique-token"),
  user: null,
  products: [],
  category: "",
  subcategory: "",
  query: "",
  sort: "newest",
  dialogProduct: null,
  myRentals: [],
  categories: [],
};
const $ = (selector, root = document) => root.querySelector(selector);
const dialog = $("#dialog-backdrop");
const dialogContent = $("#dialog-content");
const dialogCard = $("#dialog-card");
let toastTimer;

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function imageURL(value, width = 900) {
  return value || "/product-fallback.svg";
}

function money(value) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
}

function notify(message, error = false) {
  const toast = $("#toast-message");
  toast.textContent = message;
  toast.classList.toggle("error", error);
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3300);
}

async function api(url, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  let response;
  try {
    response = await fetch(url, { ...options, headers });
  } catch {
    throw new Error("Could not reach RENTIQUE. Check your connection and try again.");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.token && !url.includes("/auth/")) {
      state.token = null;
      state.user = null;
      localStorage.removeItem("rentique-token");
      renderAccountButton();
    }
    throw new Error(body.error || "Something went wrong. Please try again.");
  }
  return body;
}

function categoryMarkup() {
  $("#category-grid").innerHTML = state.categories.map((item) => `
    <button class="category-card" type="button" data-category="${escapeHTML(item.name)}" aria-label="Explore ${escapeHTML(item.name)}">
      <img src="${escapeHTML(imageURL(item.image, 600))}" alt="${escapeHTML(item.name)} rentals" loading="lazy" onerror="this.onerror=null;this.src='/product-fallback.svg'">
      <div class="category-card-copy"><div><h3>${escapeHTML(item.name)}</h3><small>${escapeHTML(item.note)}</small></div><span aria-hidden="true">↗</span></div>
    </button>`).join("");
  $("#category-filter").innerHTML = `<option value="">All categories</option>${state.categories.map((item) => `<option value="${escapeHTML(item.name)}">${escapeHTML(item.name)}</option>`).join("")}`;
}

function updateSubcategoryFilter() {
  const filter = $("#subcategory-filter");
  const options = state.categories.find((item) => item.name === state.category)?.subcategories || [];
  filter.classList.toggle("d-none", options.length === 0);
  filter.innerHTML = `<option value="">All types</option>${options.map((item) => `<option value="${escapeHTML(item)}">${escapeHTML(item)}</option>`).join("")}`;
  filter.value = state.subcategory;
}

function productCard(product) {
  const id = escapeHTML(product._id);
  return `<article class="product-card">
    <div class="product-image-wrap">
      <img class="product-image" src="${escapeHTML(imageURL(product.image, 700))}" alt="${escapeHTML(product.name)}" loading="lazy" onerror="this.onerror=null;this.src='/product-fallback.svg'">
      <span class="image-tag">${escapeHTML(product.subcategory || product.category)}</span>
    </div>
    <div class="product-info">
      <div class="product-category">${escapeHTML(product.category)}</div>
      <h3 class="product-title" title="${escapeHTML(product.name)}">${escapeHTML(product.name)}</h3>
      <div class="product-rating" aria-label="Rated ${Number(product.rating || 0).toFixed(1)} out of 5">★★★★★ <span>${Number(product.rating || 0).toFixed(1)} · Available</span></div>
      <div class="product-owner">Listed by ${escapeHTML(product.owner?.name || "A RENTIQUE host")}</div>
      <div class="product-price">${money(product.pricePerDay)} <small>/ day</small></div>
      <div class="product-actions"><button type="button" data-view="${id}">View details</button><button type="button" data-rent="${id}">Rent now</button></div>
    </div>
  </article>`;
}

async function loadProducts() {
  const grid = $("#product-grid");
  grid.innerHTML = '<div class="dashboard-empty">Finding lovely things for you…</div>';
  const params = new URLSearchParams();
  if (state.query) params.set("q", state.query);
  if (state.category) params.set("category", state.category);
  if (state.subcategory) params.set("subcategory", state.subcategory);
  if (state.sort) params.set("sort", state.sort);
  try {
    const data = await api(`/api/products?${params}`);
    state.products = data.products;
    grid.innerHTML = state.products.map(productCard).join("");
    $("#empty-state").classList.toggle("d-none", state.products.length > 0);
    grid.classList.toggle("d-none", state.products.length === 0);
    $("#listing-title").innerHTML = state.category ? `${escapeHTML(state.category)} <em>finds.</em>` : state.query ? `Search <em>finds.</em>` : "A few <em>favorites.</em>";
    $("#listing-eyebrow").textContent = state.query ? `RESULTS FOR “${state.query.toUpperCase()}”` : state.category ? "A THOUGHTFUL LITTLE COLLECTION" : "GOOD FINDS, READY TO GO";
  } catch (error) {
    grid.innerHTML = `<div class="dashboard-empty">${escapeHTML(error.message)}</div>`;
  }
}

function openDialog(content, wide = false) {
  dialogContent.innerHTML = content;
  dialogCard.classList.toggle("wide", wide);
  dialog.classList.remove("d-none");
  document.body.style.overflow = "hidden";
  $(".dialog-close").focus();
}

function closeDialog() {
  dialog.classList.add("d-none");
  dialogContent.innerHTML = "";
  document.body.style.overflow = "";
  state.dialogProduct = null;
}

function renderAccountButton() {
  $("#account-label").textContent = state.user?.role === "admin"
    ? "Admin dashboard"
    : state.user ? `Hello, ${state.user.name.split(" ")[0]}` : "Log in / Sign up";
}

function authDialog(mode = "login", message = "") {
  const registering = mode === "register";
  openDialog(`
    <span class="dialog-kicker">WELCOME TO RENTIQUE</span>
    <h2 id="dialog-title">${registering ? "Make yourself at home." : "Lovely to see you."}</h2>
    ${message ? `<p class="dialog-alert">${escapeHTML(message)}</p>` : ""}
    <form id="auth-form">
      ${registering ? '<div class="form-field"><label for="auth-name">Your name</label><input id="auth-name" name="name" autocomplete="name" required minlength="2" maxlength="80"></div>' : ""}
      <div class="form-field"><label for="auth-email">Email address</label><input id="auth-email" name="email" type="email" autocomplete="email" required></div>
      <div class="form-field"><label for="auth-password">Password</label><input id="auth-password" name="password" type="password" autocomplete="${registering ? "new-password" : "current-password"}" minlength="${registering ? "8" : "1"}" required></div>
      <button class="button-primary dialog-submit" type="submit">${registering ? "Create your account" : "Log in"} <span>→</span></button>
    </form>
    <p class="dialog-switch">${registering ? "Already part of the good things?" : "New to RENTIQUE?"} <button type="button" data-auth-switch="${registering ? "login" : "register"}">${registering ? "Log in" : "Create an account"}</button></p>`);
}

function listingDialog(product = null) {
  if (!state.user) {
    authDialog("login", "Sign in or create an account to share your listings.");
    return;
  }
  const editing = Boolean(product);
  openDialog(`
    <span class="dialog-kicker">${editing ? "YOUR RENTIQUE COLLECTION" : "PASS IT ON BEAUTIFULLY"}</span>
    <h2 id="dialog-title">${editing ? "Edit your listing." : "Share something lovely."}</h2>
    <form id="listing-form" data-id="${editing ? escapeHTML(product._id) : ""}">
      <div class="form-field"><label for="listing-name">Listing name</label><input id="listing-name" name="name" required minlength="3" maxlength="100" value="${editing ? escapeHTML(product.name) : ""}"></div>
      <div class="form-row">
        <div class="form-field"><label for="listing-category">Category</label><select id="listing-category" name="category" required><option value="">Choose one</option>${state.categories.map((item) => `<option ${editing && product.category === item.name ? "selected" : ""} value="${escapeHTML(item.name)}">${escapeHTML(item.name)}</option>`).join("")}</select></div>
        <div class="form-field"><label for="listing-subcategory">Type</label><select id="listing-subcategory" name="subcategory" required><option value="">Choose category first</option></select></div>
      </div>
      <div class="form-row">
        <div class="form-field"><label for="listing-price">Price per day (₹)</label><input id="listing-price" name="pricePerDay" type="number" min="1" step="1" required value="${editing ? escapeHTML(product.pricePerDay) : ""}"></div>
        <div class="form-field"><label for="listing-image">Image URL (optional)</label><input id="listing-image" name="image" type="url" placeholder="https://…" value="${editing ? escapeHTML(product.image || "") : ""}"></div>
      </div>
      <div class="form-field"><label for="listing-availability">Availability</label><select id="listing-availability" name="available"><option value="true" ${!editing || product.available ? "selected" : ""}>Available for rent</option><option value="false" ${editing && !product.available ? "selected" : ""}>Temporarily unavailable</option></select></div>
      <div class="form-field"><label for="listing-description">A little about it</label><textarea id="listing-description" name="description" required minlength="15" maxlength="2000">${editing ? escapeHTML(product.description) : ""}</textarea></div>
      <button class="button-primary dialog-submit" type="submit">${editing ? "Save changes" : "Publish your listing"} <span>→</span></button>
    </form>`);
  const categorySelect = $("#listing-category", dialogContent);
  const subcategorySelect = $("#listing-subcategory", dialogContent);
  const fillSubcategories = (selected = "") => {
    const selectedCategory = state.categories.find((item) => item.name === categorySelect.value);
    const options = selectedCategory?.subcategories || [];
    subcategorySelect.innerHTML = options.length
      ? `<option value="">Choose a type</option>${options.map((item) => `<option value="${escapeHTML(item)}" ${selected === item ? "selected" : ""}>${escapeHTML(item)}</option>`).join("")}`
      : '<option value="">Choose category first</option>';
  };
  categorySelect.addEventListener("change", () => fillSubcategories());
  if (editing) fillSubcategories(product.subcategory);
}

async function productDetails(id) {
  try {
    const { product } = await api(`/api/products/${encodeURIComponent(id)}`);
    state.dialogProduct = product;
    const owns = state.user && String(product.owner?._id || product.owner) === state.user.id;
    openDialog(`
      <div class="detail-layout">
        <img src="${escapeHTML(imageURL(product.image))}" alt="${escapeHTML(product.name)}" onerror="this.onerror=null;this.src='/product-fallback.svg'">
        <div class="detail-copy">
          <span class="dialog-kicker">${escapeHTML(product.category)} · ${escapeHTML(product.subcategory)}</span>
          <h2 id="dialog-title">${escapeHTML(product.name)}</h2>
          <div class="product-rating">★★★★★ <span>${Number(product.rating || 0).toFixed(1)} · Available now</span></div>
          <p class="detail-description">${escapeHTML(product.description)}</p>
          <p class="detail-owner">Listed by <strong>${escapeHTML(product.owner?.name || "A RENTIQUE host")}</strong></p>
          <div class="product-price">${money(product.pricePerDay)} <small>/ day</small></div>
          ${owns ? '<p class="detail-description">This is your listing. Manage it from your account.</p>' : `
          <form id="rent-form" class="detail-rent-form" data-id="${escapeHTML(product._id)}">
            <div class="form-row">
              <div class="form-field"><label for="rent-start">Start date</label><input id="rent-start" name="startDate" type="date" required></div>
              <div class="form-field"><label for="rent-days">How many days?</label><input id="rent-days" name="days" type="number" min="1" max="90" value="2" required></div>
            </div>
            <div class="detail-total">Estimated total <strong id="rent-total">${money(product.pricePerDay * 2)}</strong></div>
            <h3 class="address-heading">Delivery address</h3>
            <div class="form-field"><label for="delivery-name">Full name</label><input id="delivery-name" name="deliveryFullName" autocomplete="name" maxlength="80" required value="${escapeHTML(state.user?.name || "")}"></div>
            <div class="form-field"><label for="delivery-phone">Phone number</label><input id="delivery-phone" name="deliveryPhone" type="tel" autocomplete="tel" minlength="8" maxlength="24" required value="${escapeHTML(state.user?.phone || "")}"></div>
            <div class="form-row">
              <div class="form-field"><label for="delivery-house">House number</label><input id="delivery-house" name="deliveryHouseNumber" autocomplete="address-line1" maxlength="80" required value="${escapeHTML(state.user?.address?.houseNumber || "")}"></div>
              <div class="form-field"><label for="delivery-street">Street</label><input id="delivery-street" name="deliveryStreet" autocomplete="address-line2" maxlength="120" required value="${escapeHTML(state.user?.address?.street || "")}"></div>
            </div>
            <div class="form-row">
              <div class="form-field"><label for="delivery-city">City</label><input id="delivery-city" name="deliveryCity" autocomplete="address-level2" maxlength="80" required value="${escapeHTML(state.user?.address?.city || "")}"></div>
              <div class="form-field"><label for="delivery-state">State</label><input id="delivery-state" name="deliveryState" autocomplete="address-level1" maxlength="80" required value="${escapeHTML(state.user?.address?.state || "")}"></div>
            </div>
            <div class="form-field"><label for="delivery-pincode">Pincode</label><input id="delivery-pincode" name="deliveryPincode" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="postal-code" required value="${escapeHTML(state.user?.address?.pincode || "")}"></div>
            <p class="detail-description">Send a request first. If the owner accepts, you can complete a DEMO MODE payment with no real payment details.</p>
            <button class="button-primary dialog-submit" type="submit">Send rental request <span>→</span></button>
          </form>`}
        </div>
      </div>`, true);
    const dateInput = $("#rent-start", dialogContent);
    if (dateInput) {
      dateInput.min = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      $("#rent-days", dialogContent).addEventListener("input", updateRentTotal);
    }
  } catch (error) {
    notify(error.message, true);
  }
}

function updateRentTotal() {
  const days = Number($("#rent-days", dialogContent)?.value || 0);
  if (state.dialogProduct) $("#rent-total", dialogContent).textContent = money(state.dialogProduct.pricePerDay * days);
}

function showDemoPayment(rental) {
  const payment = rental.payment || {};
  const total = payment.amount ? payment.amount / 100 : rental.totalPrice;
  openDialog(`
    <span class="dialog-kicker">DEMO MODE · NO REAL CHARGE</span>
    <h2 id="dialog-title">Complete your booking.</h2>
    <p class="detail-description">${escapeHTML(rental.product?.name || "Rental item")} · Booking ${escapeHTML(rental.bookingId || "")}</p>
    <div class="payment-summary">
      <div class="payment-summary-row"><span>Rental dates</span><strong>${formatDate(rental.startDate)} – ${formatDate(rental.endDate)}</strong></div>
      <div class="payment-summary-row"><span>Duration</span><strong>${rental.days} ${rental.days === 1 ? "day" : "days"}</strong></div>
      <div class="payment-summary-row total"><span>Total · INR</span><strong>${money(total)}</strong></div>
    </div>
    <div class="demo-payment-options" role="radiogroup" aria-label="Choose a simulated payment method">
      <label><input type="radio" name="demo-payment-method" value="UPI" checked><span><strong>UPI</strong><small>Simulated UPI payment</small></span></label>
      <label><input type="radio" name="demo-payment-method" value="Card"><span><strong>Card</strong><small>Simulated credit or debit card</small></span></label>
      <label><input type="radio" name="demo-payment-method" value="Net Banking"><span><strong>Net Banking</strong><small>Simulated bank transfer</small></span></label>
    </div>
    <p class="demo-payment-notice">DEMO MODE: no card number, UPI ID, PIN, or bank details are collected. No real payment is made.</p>
    <button class="button-primary dialog-submit" type="button" data-demo-pay data-rental-id="${escapeHTML(rental._id)}">Confirm Demo Payment · ${money(total)}</button>`, true);
}

function showDemoPaymentSuccess(result) {
  openDialog(`
    <span class="dialog-kicker">DEMO MODE · PAYMENT SUCCESSFUL</span>
    <h2 id="dialog-title">Payment Successful!</h2>
    <p class="detail-description">Your demo payment is recorded and your booking is confirmed.</p>
    <div class="payment-summary">
      <div class="payment-summary-row"><span>Booking ID</span><strong>${escapeHTML(result.bookingId)}</strong></div>
      <div class="payment-summary-row"><span>Demo payment ID</span><strong>${escapeHTML(result.demoPaymentId)}</strong></div>
      <div class="payment-summary-row total"><span>Status</span><strong>Confirmed · DEMO MODE</strong></div>
    </div>
    <button class="button-primary dialog-submit" type="button" data-show-history>View active rentals</button>`);
}

function formatDate(value) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function paymentHistoryItem(payment) {
  const product = payment.product || {};
  const mode = payment.mode === "demo" ? "DEMO MODE" : "DEMO MODE · Razorpay TEST legacy";
  const paymentId = payment.demoPaymentId || payment.razorpayPaymentId;
  return `<div class="dashboard-item"><img src="${escapeHTML(imageURL(product.image, 200))}" alt="" onerror="this.onerror=null;this.src='/product-fallback.svg'"><div class="dashboard-item-copy"><strong>${escapeHTML(product.name || "Rental payment")} · ${escapeHTML(payment.bookingId)}</strong><span>${money(payment.amount / 100)} ${escapeHTML(payment.currency)} · ${formatDate(payment.createdAt)} · ${mode}${payment.paymentMethod ? ` · ${escapeHTML(payment.paymentMethod)}` : ""}${paymentId ? ` · ${escapeHTML(paymentId)}` : ""}</span></div><span class="status-pill">${escapeHTML(payment.status)}</span></div>`;
}

function rentalStatusLabel(status) {
  return ({
    awaiting_payment: "Awaiting payment",
    pending: "Pending",
    approved: "Accepted",
    confirmed: "Active",
    declined: "Rejected",
    cancelled: "Cancelled",
  })[status] || status;
}

function deliveryStatusLabel(status) {
  return ({
    order_confirmed: "Order Confirmed",
    out_for_delivery: "Out for Delivery",
    delivered: "Delivered",
    returned: "Returned",
  })[status] || "Not started";
}

function dashboardItem(rental, isRequest = false, actions = true) {
  const product = rental.product || {};
  const payment = rental.payment || {};
  let right = `<div class="dashboard-item-status"><span class="status-pill">${escapeHTML(rentalStatusLabel(rental.status))}</span>${rental.status === "confirmed" ? `<span class="status-pill">${escapeHTML(deliveryStatusLabel(rental.deliveryStatus))}</span>` : ""}<span class="status-pill">Payment: ${escapeHTML(payment.status || "—")}${payment.mode === "demo" ? " · DEMO MODE" : ""}</span></div>`;
  if (actions && isRequest && rental.status === "pending") {
    right = `<div class="dashboard-actions"><button type="button" data-rental-status="approved" data-id="${escapeHTML(rental._id)}">Accept</button><button class="danger" type="button" data-rental-status="declined" data-id="${escapeHTML(rental._id)}">Reject</button></div>`;
  } else if (actions && !isRequest && rental.status === "approved" && payment.status === "pending") {
    right = `<div class="dashboard-actions"><button type="button" data-pay-rental="${escapeHTML(rental._id)}">Pay Now</button></div>`;
  } else if (actions && !isRequest && rental.status === "pending") {
    right = `<div class="dashboard-actions"><button class="danger" type="button" data-rental-status="cancelled" data-id="${escapeHTML(rental._id)}">Cancel request</button></div>`;
  }
  const dateDetails = `${formatDate(rental.startDate)} – ${formatDate(rental.endDate)} · ${rental.days} days · ${money(rental.totalPrice)}`;
  const contact = isRequest
    ? `${escapeHTML(rental.renter?.name || "Renter")} · ${escapeHTML(rental.renter?.email || "")}`
    : `${escapeHTML(rental.owner?.name || "Host")}`;
  const address = rental.deliveryAddress
    ? `<br>Delivery: ${escapeHTML(rental.deliveryAddress.fullName || "")}, ${escapeHTML(rental.deliveryAddress.houseNumber || "")} ${escapeHTML(rental.deliveryAddress.street || "")}, ${escapeHTML(rental.deliveryAddress.city || "")}, ${escapeHTML(rental.deliveryAddress.state || "")} ${escapeHTML(rental.deliveryAddress.pincode || "")} · ${escapeHTML(rental.deliveryAddress.phone || "")}`
    : "";
  const detail = `${contact}<br>${dateDetails}${address}${rental.status === "confirmed" ? `<br>Tracking: ${escapeHTML(deliveryStatusLabel(rental.deliveryStatus))}` : ""} · Payment ${escapeHTML(payment.status || "pending")}${payment.mode === "demo" ? " · DEMO MODE" : ""}`;
  return `<div class="dashboard-item"><img src="${escapeHTML(imageURL(product.image, 200))}" alt="" onerror="this.onerror=null;this.src='/product-fallback.svg'"><div class="dashboard-item-copy"><strong>${escapeHTML(product.name || "Unavailable listing")} · ${escapeHTML(rental.bookingId || "")}</strong><span>${detail}</span></div>${right}</div>`;
}

async function dashboard(tab = "overview") {
  if (!state.user) {
    authDialog("login", "Sign in to see your RENTIQUE account.");
    return;
  }
  if (state.user.role === "admin") {
    window.location.assign("/admin");
    return;
  }
  if (tab === "logout") return signOut();
  openDialog('<span class="dialog-kicker">YOUR RENTIQUE</span><h2 id="dialog-title">Your little corner.</h2><div class="tab-row" id="dashboard-tabs"></div><div id="dashboard-content"><div class="dashboard-empty">Loading your RENTIQUE…</div></div>', true);
  const tabs = [
    ["overview", "Overview"],
    ["listings", "My listings"],
    ["requests", "Incoming requests"],
    ["rental-requests", "My rental requests"],
    ["active-rentals", "Active rentals"],
    ["history", "Rental history"],
    ["profile", "My profile"],
    ["notifications", "Notifications"],
    ["payments", "Payment history"],
    ["logout", "Log out"],
  ];
  $("#dashboard-tabs", dialogContent).innerHTML = tabs.map(([key, label]) => `<button class="tab-button ${tab === key ? "active" : ""}" type="button" data-tab="${key}">${label}</button>`).join("");
  if (tab === "logout") return signOut();
  try {
    const [mine, requests, myRentals, payments, overview, notifications] = await Promise.all([
      api("/api/products/mine"),
      api("/api/rentals/requests"),
      api("/api/rentals/mine"),
      api("/api/payments/mine"),
      api("/api/dashboard/overview"),
      api("/api/notifications/mine"),
    ]);
    state.myRentals = myRentals.rentals;
    const content = $("#dashboard-content", dialogContent);
    if (tab === "overview") {
      const stats = overview.stats;
      content.innerHTML = `<div class="dashboard-stats">
        <button type="button" data-dashboard-tab="listings"><span>My listings</span><strong>${stats.listings}</strong></button>
        <button type="button" data-dashboard-tab="requests"><span>Incoming requests</span><strong>${stats.incomingRequests}</strong></button>
        <button type="button" data-dashboard-tab="rental-requests"><span>My requests</span><strong>${stats.rentalRequests}</strong></button>
        <button type="button" data-dashboard-tab="active-rentals"><span>Active rentals</span><strong>${stats.activeRentals}</strong></button>
        <button type="button" data-dashboard-tab="notifications"><span>Unread notifications</span><strong>${stats.unreadNotifications}</strong></button>
        <div class="dashboard-stat"><span>Paid rentals</span><strong>${money(stats.paidAmount / 100)}</strong></div>
      </div><p class="detail-description mt-3">Your marketplace activity, updated from your RENTIQUE account records.</p>`;
    } else if (tab === "profile") {
      const address = state.user.address || {};
      content.innerHTML = `<form id="profile-form" class="profile-card">
        <span class="dialog-kicker">YOUR ACCOUNT</span><h3>My profile</h3>
        <p>${escapeHTML(state.user.email)} · User account</p>
        <div class="form-field"><label for="profile-name">Full name</label><input id="profile-name" name="name" required minlength="2" maxlength="80" value="${escapeHTML(state.user.name)}"></div>
        <div class="form-field"><label for="profile-phone">Phone number</label><input id="profile-phone" name="phone" type="tel" maxlength="24" value="${escapeHTML(state.user.phone || "")}"></div>
        <div class="form-row">
          <div class="form-field"><label for="profile-house">House number</label><input id="profile-house" name="houseNumber" maxlength="80" value="${escapeHTML(address.houseNumber || "")}"></div>
          <div class="form-field"><label for="profile-street">Street</label><input id="profile-street" name="street" maxlength="120" value="${escapeHTML(address.street || "")}"></div>
        </div>
        <div class="form-row">
          <div class="form-field"><label for="profile-city">City</label><input id="profile-city" name="city" maxlength="80" value="${escapeHTML(address.city || "")}"></div>
          <div class="form-field"><label for="profile-state">State</label><input id="profile-state" name="state" maxlength="80" value="${escapeHTML(address.state || "")}"></div>
        </div>
        <div class="form-field"><label for="profile-pincode">Pincode</label><input id="profile-pincode" name="pincode" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="${escapeHTML(address.pincode || "")}"></div>
        <button class="button-primary" type="submit">Save profile</button>
      </form>`;
    } else if (tab === "listings") {
      content.innerHTML = `<div class="d-flex justify-content-end mb-3"><button class="button-outline" type="button" data-new-listing>+ Add a listing</button></div>
        <div class="dashboard-list">${mine.products.length ? mine.products.map((item) => `<div class="dashboard-item"><img src="${escapeHTML(imageURL(item.image, 200))}" alt="" onerror="this.onerror=null;this.src='/product-fallback.svg'"><div class="dashboard-item-copy"><strong>${escapeHTML(item.name)}</strong><span>${escapeHTML(item.category)} · ${money(item.pricePerDay)} / day · ${item.available ? "Available" : "Unavailable"}</span></div><div class="dashboard-actions"><button type="button" data-edit="${escapeHTML(item._id)}">Edit</button><button class="danger" type="button" data-delete="${escapeHTML(item._id)}">Remove</button></div></div>`).join("") : '<div class="dashboard-empty">You have not shared a listing yet. Give something lovely a second life.</div>'}</div>`;
    } else if (tab === "requests") {
      content.innerHTML = `<div class="dashboard-list">${requests.rentals.length ? requests.rentals.map((rental) => dashboardItem(rental, true)).join("") : '<div class="dashboard-empty">No rental requests just yet. They’ll appear here when someone loves one of your listings.</div>'}</div>`;
    } else if (tab === "rental-requests") {
      const rentals = myRentals.rentals.filter((rental) => ["pending", "approved", "declined", "cancelled", "awaiting_payment"].includes(rental.status));
      content.innerHTML = `<div class="dashboard-list">${rentals.length ? rentals.map((rental) => dashboardItem(rental)).join("") : '<div class="dashboard-empty">Your rental requests will appear here.</div>'}</div>`;
    } else if (tab === "active-rentals") {
      const rentals = myRentals.rentals.filter((rental) => rental.status === "confirmed" && rental.deliveryStatus !== "returned");
      content.innerHTML = `<div class="dashboard-list">${rentals.length ? rentals.map((rental) => dashboardItem(rental, false, false)).join("") : '<div class="dashboard-empty">You have no active rentals right now.</div>'}</div>`;
    } else if (tab === "history") {
      const rentals = myRentals.rentals.filter((rental) => ["declined", "cancelled"].includes(rental.status)
        || rental.deliveryStatus === "returned"
        || (rental.status === "confirmed" && new Date(rental.endDate) < new Date()));
      content.innerHTML = `<div class="dashboard-list">${rentals.length ? rentals.map((rental) => dashboardItem(rental, false, false)).join("") : '<div class="dashboard-empty">Completed and cancelled rentals will appear here.</div>'}</div>`;
    } else if (tab === "notifications") {
      content.innerHTML = `<div class="dashboard-list">${notifications.notifications.length ? notifications.notifications.map((item) => `<div class="dashboard-item notification-item ${item.readAt ? "" : "unread"}"><div class="dashboard-item-copy"><strong>${escapeHTML(item.message)}</strong><span>${formatDate(item.createdAt)}</span></div>${item.readAt ? '<span class="status-pill">Read</span>' : `<button class="admin-action" type="button" data-notification-read="${escapeHTML(item._id)}">Mark read</button>`}</div>`).join("") : '<div class="dashboard-empty">You are all caught up. New activity will appear here.</div>'}</div>`;
    } else {
      content.innerHTML = `<div class="dashboard-list">${payments.payments.length ? payments.payments.map(paymentHistoryItem).join("") : '<div class="dashboard-empty">Your DEMO MODE rental payments will appear here.</div>'}</div>`;
    }
  } catch (error) {
    $("#dashboard-content", dialogContent).innerHTML = `<div class="dialog-alert">${escapeHTML(error.message)}</div>`;
  }
}

async function signOut() {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } catch {
    // Clear the local session even when the API is unreachable.
  }
  state.token = null;
  state.user = null;
  localStorage.removeItem("rentique-token");
  renderAccountButton();
  closeDialog();
  notify("You’re signed out. See you soon.");
}

$("#year").textContent = new Date().getFullYear();
renderAccountButton();
api("/api/categories/catalog").then(({ categories }) => {
  state.categories = categories;
  categoryMarkup();
  return loadProducts();
}).catch((error) => {
  $("#product-grid").innerHTML = `<div class="dashboard-empty">${escapeHTML(error.message)}</div>`;
});

if (state.token) {
  api("/api/auth/me").then(({ user }) => {
    state.user = user;
    renderAccountButton();
  }).catch(() => {
    state.token = null;
    localStorage.removeItem("rentique-token");
  });
}

$("#search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  state.query = $("#search-input").value.trim();
  state.category = "";
  state.subcategory = "";
  $("#category-filter").value = "";
  updateSubcategoryFilter();
  loadProducts();
  $("#featured").scrollIntoView({ behavior: "smooth" });
});

$("#category-filter").addEventListener("change", () => {
  state.category = $("#category-filter").value;
  state.subcategory = "";
  updateSubcategoryFilter();
  loadProducts();
});
$("#subcategory-filter").addEventListener("change", () => {
  state.subcategory = $("#subcategory-filter").value;
  loadProducts();
});
$("#sort-filter").addEventListener("change", () => {
  state.sort = $("#sort-filter").value;
  loadProducts();
});

document.addEventListener("click", async (event) => {
  const categoryButton = event.target.closest("[data-category]");
  if (categoryButton) {
    state.category = categoryButton.dataset.category;
    state.subcategory = "";
    state.query = "";
    $("#search-input").value = "";
    $("#category-filter").value = state.category;
    updateSubcategoryFilter();
    await loadProducts();
    $("#featured").scrollIntoView({ behavior: "smooth" });
    return;
  }
  if (event.target.closest("[data-clear-filters]")) {
    state.category = "";
    state.subcategory = "";
    state.query = "";
    $("#search-input").value = "";
    $("#category-filter").value = "";
    updateSubcategoryFilter();
    loadProducts();
  }
  const viewButton = event.target.closest("[data-view]");
  if (viewButton) return productDetails(viewButton.dataset.view);
  const rentButton = event.target.closest("[data-rent]");
  if (rentButton) return productDetails(rentButton.dataset.rent);
  if (event.target.closest("#account-button")) {
    if (state.user?.role === "admin") return window.location.assign("/admin");
    return state.user ? dashboard("overview") : authDialog("login");
  }
  if (event.target.closest("#list-link, #host-list-button, #footer-list-link")) return listingDialog();
  if (event.target.closest(".dialog-close") || event.target === dialog) closeDialog();
  const authSwitch = event.target.closest("[data-auth-switch]");
  if (authSwitch) authDialog(authSwitch.dataset.authSwitch);
  const tab = event.target.closest("[data-tab]");
  if (tab) dashboard(tab.dataset.tab);
  const dashboardTab = event.target.closest("[data-dashboard-tab]");
  if (dashboardTab) dashboard(dashboardTab.dataset.dashboardTab);
  const markRead = event.target.closest("[data-notification-read]");
  if (markRead) {
    try {
      await api(`/api/notifications/${encodeURIComponent(markRead.dataset.notificationRead)}/read`, { method: "PATCH" });
      dashboard("notifications");
    } catch (error) {
      notify(error.message, true);
    }
  }
  const payRental = event.target.closest("[data-pay-rental]");
  if (payRental) {
    const rental = state.myRentals.find((item) => item._id === payRental.dataset.payRental);
    if (rental) showDemoPayment(rental);
  }
  const demoPay = event.target.closest("[data-demo-pay]");
  if (demoPay) {
    const paymentMethod = $('input[name="demo-payment-method"]:checked', dialogContent)?.value;
    demoPay.disabled = true;
    try {
      const result = await api("/api/payments/demo/confirm", {
        method: "POST",
        body: JSON.stringify({ rentalId: demoPay.dataset.rentalId, paymentMethod }),
      });
      showDemoPaymentSuccess(result);
    } catch (error) {
      demoPay.disabled = false;
      notify(error.message, true);
    }
  }
  if (event.target.closest("[data-show-history]")) dashboard("active-rentals");
  if (event.target.closest("[data-new-listing]")) listingDialog();
  const edit = event.target.closest("[data-edit]");
  if (edit) {
    try {
      const { product } = await api(`/api/products/${encodeURIComponent(edit.dataset.edit)}`);
      listingDialog(product);
    } catch (error) { notify(error.message, true); }
  }
  const remove = event.target.closest("[data-delete]");
  if (remove) {
    if (!window.confirm("Remove this listing from RENTIQUE?")) return;
    try {
      await api(`/api/products/${encodeURIComponent(remove.dataset.delete)}`, { method: "DELETE" });
      notify("Your listing has been removed.");
      dashboard("listings");
      loadProducts();
    } catch (error) { notify(error.message, true); }
  }
  const status = event.target.closest("[data-rental-status]");
  if (status) {
    try {
      await api(`/api/rentals/${encodeURIComponent(status.dataset.id)}/status`, { method: "PATCH", body: JSON.stringify({ status: status.dataset.rentalStatus }) });
      const message = {
        approved: "Request accepted.",
        declined: "Request rejected.",
        cancelled: "Your pending request was cancelled.",
      }[status.dataset.rentalStatus];
      notify(message);
      dashboard(status.dataset.rentalStatus === "cancelled" ? "rental-requests" : "requests");
    } catch (error) { notify(error.message, true); }
  }
});

document.addEventListener("submit", async (event) => {
  if (event.target.id === "auth-form") {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    const mode = data.name ? "register" : "login";
    try {
      const result = await api(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify(data) });
      state.token = result.token;
      state.user = result.user;
      localStorage.setItem("rentique-token", result.token);
      renderAccountButton();
      closeDialog();
      if (state.user.role === "admin") {
        window.location.assign("/admin");
        return;
      }
      notify(`Welcome ${state.user.name.split(" ")[0]} — so glad you’re here.`);
      dashboard("overview");
    } catch (error) {
      authDialog(mode, error.message);
    }
  }
  if (event.target.id === "profile-form") {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    const profile = {
      name: data.name,
      phone: data.phone,
      address: {
        houseNumber: data.houseNumber,
        street: data.street,
        city: data.city,
        state: data.state,
        pincode: data.pincode,
      },
    };
    try {
      const result = await api("/api/users/me", { method: "PATCH", body: JSON.stringify(profile) });
      state.user = result.user;
      notify("Your profile has been updated.");
      dashboard("profile");
    } catch (error) {
      const alert = document.createElement("p");
      alert.className = "dialog-alert";
      alert.textContent = error.message;
      event.target.prepend(alert);
    }
  }
  if (event.target.id === "listing-form") {
    event.preventDefault();
    const form = event.target;
    const data = Object.fromEntries(new FormData(form));
    data.pricePerDay = Number(data.pricePerDay);
    data.available = data.available !== "false";
    const id = form.dataset.id;
    try {
      await api(id ? `/api/products/${encodeURIComponent(id)}` : "/api/products", {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify(data),
      });
      closeDialog();
      notify(id ? "Your listing has been updated." : "Your listing is now live.");
      loadProducts();
      await dashboard("listings");
    } catch (error) {
      const alert = document.createElement("p");
      alert.className = "dialog-alert";
      alert.textContent = error.message;
      form.prepend(alert);
    }
  }
  if (event.target.id === "rent-form") {
    event.preventDefault();
    const form = event.target;
    if (form.dataset.processing === "true") return;
    form.dataset.processing = "true";
    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    data.days = Number(data.days);
    data.deliveryAddress = {
      fullName: data.deliveryFullName,
      phone: data.deliveryPhone,
      houseNumber: data.deliveryHouseNumber,
      street: data.deliveryStreet,
      city: data.deliveryCity,
      state: data.deliveryState,
      pincode: data.deliveryPincode,
    };
    if (!state.user) {
      form.dataset.processing = "false";
      submitButton.disabled = false;
      authDialog("login", "Sign in or create an account to rent this listing.");
      return;
    }
    const requestKey = form.dataset.requestKey || (window.crypto?.randomUUID
      ? window.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
    form.dataset.requestKey = requestKey;
    try {
      const result = await api("/api/rentals", {
        method: "POST",
        body: JSON.stringify({ ...data, productId: form.dataset.id, requestKey }),
      });
      closeDialog();
      notify(`Rental request sent. Booking ${result.bookingId} is waiting for the owner's decision.`);
      await dashboard("rental-requests");
    } catch (error) {
      form.dataset.processing = "false";
      submitButton.disabled = false;
      const alert = document.createElement("p");
      alert.className = "dialog-alert";
      alert.textContent = error.message;
      form.prepend(alert);
    }
  }
});
const navToggle = $(".nav-toggle");
navToggle.addEventListener("click", () => {
  const open = $(".nav-content").classList.toggle("open");
  navToggle.setAttribute("aria-expanded", String(open));
});
document.querySelectorAll("[data-home]").forEach((link) => link.addEventListener("click", (event) => {
  event.preventDefault();
  state.category = "";
  state.subcategory = "";
  state.query = "";
  $("#search-input").value = "";
  $("#category-filter").value = "";
  updateSubcategoryFilter();
  loadProducts();
  window.scrollTo({ top: 0, behavior: "smooth" });
}));

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !dialog.classList.contains("d-none")) closeDialog();
});
