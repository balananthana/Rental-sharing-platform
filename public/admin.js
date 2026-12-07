const adminToken = localStorage.getItem("rentique-token");
const adminTabs = [
  ["overview", "Overview"],
  ["users", "User management"],
  ["products", "Listing management"],
  ["categories", "Category management"],
  ["rentals", "Rental requests"],
  ["demo-owner", "Demo Owner"],
  ["deliveries", "Delivery management"],
  ["payments", "Payment records"],
  ["reports", "Reports / analytics"],
];
let activeTab = "overview";
let toastTimer;
let adminProducts = [];
let adminCategories = [];
let productPreviewObjectUrl = "";
const adminPanel = document.querySelector("#admin-panel");
const adminTabBar = document.querySelector("#admin-tabs");

function safe(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function formatMoney(amount, paise = false) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise ? amount / 100 : amount);
}

function formatDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

function rentalLabel(status) {
  return ({ pending: "Pending", approved: "Accepted", declined: "Rejected", cancelled: "Cancelled", confirmed: "Active", awaiting_payment: "Awaiting payment" })[status] || status;
}

function deliveryLabel(status) {
  return ({ order_confirmed: "Order Confirmed", out_for_delivery: "Out for Delivery", delivered: "Delivered", returned: "Returned" })[status] || "Not started";
}

function showNotice(message, error = false) {
  const toast = document.querySelector("#toast-message");
  toast.textContent = message;
  toast.classList.toggle("error", error);
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3500);
}

async function adminApi(path, options = {}) {
  const headers = {
    ...(options.body && !(options.body instanceof Blob) ? { "Content-Type": "application/json" } : {}),
    ...options.headers,
    Authorization: `Bearer ${adminToken}`,
  };
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      localStorage.removeItem("rentique-token");
      window.location.replace("/");
    }
    throw new Error(data.error || "Admin request failed.");
  }
  return data;
}

function emptyTable(message) {
  return `<div class="dashboard-empty">${safe(message)}</div>`;
}

function renderUsers(users) {
  if (!users.length) return emptyTable("No registered users yet.");
  return `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th><th>Account</th><th>Action</th></tr></thead><tbody>
    ${users.map((user) => `<tr><td>${safe(user.name)}</td><td>${safe(user.email)}</td><td><span class="status-pill">${safe(user.role || "user")}</span></td><td>${formatDate(user.createdAt)}</td><td>${user.isActive ? "Active" : "Disabled"}</td><td>${user.role === "admin" ? "Protected" : `<button class="admin-action ${user.isActive ? "danger" : ""}" type="button" data-user-toggle="${safe(user._id)}" data-active="${!user.isActive}">${user.isActive ? "Disable" : "Enable"}</button>`}</td></tr>`).join("")}
    </tbody></table></div>`;
}

function renderProducts(products) {
  if (!products.length) return emptyTable("No listings found.");
  adminProducts = products;
  return `<div id="product-editor-host"></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Listing</th><th>Owner</th><th>Category</th><th>Daily rate</th><th>Availability</th><th>Actions</th></tr></thead><tbody>
    ${products.map((product) => `<tr><td><div class="admin-product-cell"><img class="admin-product-thumb" src="${safe(product.image || "/product-fallback.svg")}" alt="" onerror="this.onerror=null;this.src='/product-fallback.svg'"><span><strong>${safe(product.name)}</strong><small>${safe(product.description)}</small></span></div></td><td>${safe(product.owner?.name || "Unknown")}<small>${safe(product.owner?.email || "")}</small></td><td>${safe(product.category)}<small>${safe(product.subcategory)}</small></td><td>${formatMoney(product.pricePerDay)}</td><td>${product.isActive ? (product.available ? "Published · Available" : "Published · Unavailable") : "Hidden"}</td><td><div class="admin-product-actions"><button class="admin-action" type="button" data-product-edit="${safe(product._id)}">Edit</button><button class="admin-action" type="button" data-product-toggle="${safe(product._id)}" data-active="${!product.isActive}">${product.isActive ? "Hide" : "Publish"}</button><button class="admin-action danger" type="button" data-product-delete="${safe(product._id)}">Delete</button></div></td></tr>`).join("")}
    </tbody></table></div>`;
}

function renderProductEditor(product) {
  const categories = adminCategories.map((category) => `<option value="${safe(category.name)}" ${category.name === product.category ? "selected" : ""}>${safe(category.name)}</option>`).join("");
  const subcategories = adminCategories.find((category) => category.name === product.category)?.subcategories || [];
  const image = product.image || "";
  const host = document.querySelector("#product-editor-host");
  if (!host) return;
  host.innerHTML = `<form class="product-admin-form" id="product-edit-form" data-id="${safe(product._id)}">
    <div class="product-admin-form-heading"><div><span class="eyebrow">LISTING EDITOR</span><h2>Edit ${safe(product.name)}</h2></div><button class="admin-action" type="button" data-product-edit-cancel>Cancel</button></div>
    <div class="form-row">
      <div class="form-field"><label for="product-name">Product name</label><input id="product-name" name="name" required minlength="3" maxlength="100" value="${safe(product.name)}"></div>
      <div class="form-field"><label for="product-category">Category</label><select id="product-category" name="category" required>${categories}</select></div>
    </div>
    <div class="form-row">
      <div class="form-field"><label for="product-subcategory">Subcategory</label><select id="product-subcategory" name="subcategory" required>${subcategories.map((subcategory) => `<option value="${safe(subcategory)}" ${subcategory === product.subcategory ? "selected" : ""}>${safe(subcategory)}</option>`).join("")}</select></div>
      <div class="form-field"><label for="product-price">Daily rental price (INR)</label><input id="product-price" name="pricePerDay" type="number" min="1" step="0.01" required value="${safe(product.pricePerDay)}"></div>
    </div>
    <div class="form-row">
      <div class="form-field"><label for="product-available">Availability</label><select id="product-available" name="available"><option value="true" ${product.available ? "selected" : ""}>Available</option><option value="false" ${!product.available ? "selected" : ""}>Unavailable</option></select></div>
      <div class="form-field"><label for="product-image-url">Product image URL</label><input id="product-image-url" name="image" type="url" value="${safe(image)}" placeholder="https://…"></div>
    </div>
    <div class="form-field"><label for="product-image-file">Or upload a replacement image</label><input id="product-image-file" name="imageFile" type="file" accept="image/jpeg,image/png,image/webp"><small>JPEG, PNG, or WebP · maximum 5 MB. Uploaded images are stored in MongoDB.</small></div>
    <div class="product-preview-wrap"><img id="product-image-preview" alt="Product image preview" ${image ? `src="${safe(image)}"` : "hidden"} onerror="this.onerror=null;this.src='/product-fallback.svg'"><span id="product-preview-empty" ${image ? "hidden" : ""}>Image preview appears here</span></div>
    <div class="form-field"><label for="product-description">Description</label><textarea id="product-description" name="description" required minlength="15" maxlength="2000">${safe(product.description)}</textarea></div>
    <div class="product-admin-form-actions"><button class="button-primary" type="submit">Save listing changes</button><span>Changes are saved to the listing in MongoDB.</span></div>
  </form>`;
  const form = host.querySelector("#product-edit-form");
  const preview = form.querySelector("#product-image-preview");
  const emptyPreview = form.querySelector("#product-preview-empty");
  const refreshPreview = (source) => {
    preview.hidden = !source;
    emptyPreview.hidden = Boolean(source);
    if (source) preview.src = source;
  };
  form.elements.image.addEventListener("input", () => {
    form.elements.imageFile.value = "";
    if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
    productPreviewObjectUrl = "";
    refreshPreview(form.elements.image.value.trim());
  });
  form.elements.imageFile.addEventListener("change", () => {
    const file = form.elements.imageFile.files[0];
    if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
    productPreviewObjectUrl = "";
    if (!file) return refreshPreview(form.elements.image.value.trim());
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      form.elements.imageFile.value = "";
      refreshPreview(form.elements.image.value.trim());
      showNotice("Choose a JPEG, PNG, or WebP image up to 5 MB.", true);
      return;
    }
    productPreviewObjectUrl = URL.createObjectURL(file);
    refreshPreview(productPreviewObjectUrl);
  });
  form.elements.category.addEventListener("change", () => {
    const selectedCategory = adminCategories.find((category) => category.name === form.elements.category.value);
    form.elements.subcategory.innerHTML = (selectedCategory?.subcategories || [])
      .map((subcategory) => `<option value="${safe(subcategory)}">${safe(subcategory)}</option>`).join("");
  });
}

function renderRentals(rentals, emptyMessage = "No rental requests found.") {
  if (!rentals.length) return emptyTable(emptyMessage);
  return `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Booking</th><th>Listing</th><th>Renter</th><th>Owner</th><th>Delivery address</th><th>Dates</th><th>Total</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead><tbody>
    ${rentals.map((rental) => {
      const address = rental.deliveryAddress || {};
      return `<tr><td>${safe(rental.bookingId || rental._id)}</td><td>${safe(rental.product?.name || "Removed listing")}</td><td>${safe(rental.renter?.name || "")}<small>${safe(rental.renter?.email || "")}</small></td><td>${safe(rental.owner?.name || "")}</td><td>${safe(address.fullName || "")}<small>${safe(address.houseNumber || "")} ${safe(address.street || "")}, ${safe(address.city || "")}, ${safe(address.state || "")} ${safe(address.pincode || "")}</small><small>${safe(address.phone || "")}</small></td><td>${formatDate(rental.startDate)}<small>to ${formatDate(rental.endDate)}</small></td><td>${formatMoney(rental.totalPrice)}</td><td><span class="status-pill">${safe(rentalLabel(rental.status))}</span></td><td>${safe(rental.payment?.status || "—")}<small>DEMO MODE</small></td><td>${rental.status === "pending" ? `<button class="admin-action" type="button" data-rental-action="approved" data-id="${safe(rental._id)}">Accept</button> <button class="admin-action danger" type="button" data-rental-action="declined" data-id="${safe(rental._id)}">Reject</button>` : "—"}</td></tr>`;
    }).join("")}
    </tbody></table></div>`;
}

function renderPayments(payments) {
  if (!payments.length) return emptyTable("No payment records found.");
  return `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Booking ID</th><th>User</th><th>Listing</th><th>Payment mode / ID</th><th>Amount</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>
    ${payments.map((payment) => `<tr><td>${safe(payment.bookingId)}</td><td>${safe(payment.user?.name || "")}<small>${safe(payment.user?.email || "")}</small></td><td>${safe(payment.product?.name || "Removed listing")}</td><td>DEMO MODE<small>${safe(payment.demoPaymentId || payment.razorpayPaymentId || payment.razorpayOrderId || "—")}</small>${payment.paymentMethod ? `<small>${safe(payment.paymentMethod)}</small>` : ""}${payment.mode !== "demo" ? "<small>Razorpay TEST legacy</small>" : ""}</td><td>${formatMoney(payment.amount, true)}</td><td><span class="status-pill">${safe(payment.status)}</span></td><td>${formatDate(payment.createdAt)}</td><td>${payment.mode !== "demo" && ["paid", "refund_required"].includes(payment.status) ? `<button class="admin-action danger" type="button" data-refund="${safe(payment._id)}">Refund test payment</button>` : "—"}</td></tr>`).join("")}
    </tbody></table></div>`;
}

function renderStats(stats) {
  const cards = [
    ["Users", stats.users],
    ["Active listings", stats.listings],
    ["Categories", stats.categories],
    ["All requests", stats.rentals],
    ["Pending requests", stats.pendingRequests],
    ["Active rentals", stats.activeRentals],
    ["Paid payments", stats.paidPayments],
    ["Paid amount", formatMoney(stats.paidAmount, true)],
  ];
  return `<div class="admin-stats-grid">${cards.map(([label, value]) => `<div class="admin-stat-card"><span>${safe(label)}</span><strong>${safe(value)}</strong></div>`).join("")}</div>`;
}

function renderOverview(data) {
  const max = Math.max(1, ...data.monthlyRentals.map((item) => item.count));
  const bars = data.monthlyRentals.map((item) => `<div class="analytics-bar"><span>${safe(item.label)}</span><div><i style="width:${Math.round(item.count / max * 100)}%"></i></div><strong>${item.count}</strong></div>`).join("");
  return `${renderStats(data.stats)}<section class="admin-chart"><h2>Rental requests · last six months</h2>${bars || emptyTable("No rental activity yet.")}</section>`;
}

function renderCategories(categories) {
  return `<form class="category-admin-form" id="category-form">
    <h2>Add category</h2><div class="form-row">
      <div class="form-field"><label for="category-name">Category name</label><input id="category-name" name="name" required minlength="2" maxlength="60"></div>
      <div class="form-field"><label for="category-subcategories">Subcategories (comma separated)</label><input id="category-subcategories" name="subcategories" required placeholder="Type A, Type B"></div>
    </div>
    <div class="form-row"><div class="form-field"><label for="category-image">Image URL</label><input id="category-image" name="image" type="url"></div><div class="form-field"><label for="category-note">Short note</label><input id="category-note" name="note" maxlength="120"></div></div>
    <button class="button-primary" type="submit">Add category</button>
  </form>
  <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Category</th><th>Subcategories</th><th>Visibility</th><th>Action</th></tr></thead><tbody>
    ${categories.map((category) => `<tr><td>${safe(category.name)}</td><td>${safe(category.subcategories.join(", "))}</td><td>${category.isActive ? "Active" : "Hidden"}</td><td><button class="admin-action" type="button" data-category-edit="${safe(category._id)}" data-subcategories="${safe(category.subcategories.join(", "))}" data-image="${safe(category.image || "")}" data-note="${safe(category.note || "")}">Edit</button> <button class="admin-action ${category.isActive ? "danger" : ""}" type="button" data-category-toggle="${safe(category._id)}" data-active="${!category.isActive}">${category.isActive ? "Hide" : "Enable"}</button></td></tr>`).join("")}
  </tbody></table></div>`;
}

function renderDeliveries(rentals) {
  if (!rentals.length) return emptyTable("No paid, confirmed rentals need delivery tracking.");
  return `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Booking</th><th>Listing</th><th>Renter</th><th>Delivery address</th><th>Tracking status</th><th>Update</th></tr></thead><tbody>
    ${rentals.map((rental) => {
      const address = rental.deliveryAddress || {};
      const next = ({ order_confirmed: "out_for_delivery", out_for_delivery: "delivered", delivered: "returned" })[rental.deliveryStatus];
      return `<tr><td>${safe(rental.bookingId)}</td><td>${safe(rental.product?.name || "Removed listing")}</td><td>${safe(rental.renter?.name || "")}<small>${safe(rental.renter?.email || "")}</small></td><td>${safe(address.fullName || "")}<small>${safe(address.houseNumber || "")} ${safe(address.street || "")}, ${safe(address.city || "")}, ${safe(address.state || "")} ${safe(address.pincode || "")}</small><small>${safe(address.phone || "")}</small></td><td><span class="status-pill">${safe(deliveryLabel(rental.deliveryStatus))}</span></td><td>${next ? `<button class="admin-action" type="button" data-delivery-status="${next}" data-id="${safe(rental._id)}">Mark ${safe(deliveryLabel(next))}</button>` : "Complete"}</td></tr>`;
    }).join("")}
  </tbody></table></div>`;
}

async function loadTab(tab = activeTab) {
  activeTab = tab;
  adminTabBar.innerHTML = adminTabs.map(([key, label]) => `<button class="admin-tab ${key === activeTab ? "active" : ""}" type="button" data-admin-tab="${key}">${label}</button>`).join("");
  adminPanel.innerHTML = '<div class="dashboard-empty">Loading records…</div>';
  try {
    const endpoints = {
      "demo-owner": "/api/admin/demo-owner/rentals",
      reports: "/api/admin/overview",
    };
    const endpoint = endpoints[tab] || `/api/admin/${tab}`;
    const data = await adminApi(endpoint);
    if (tab === "demo-owner") {
      const ownerHeading = data.owner
        ? `<p class="detail-description">Manage requests for listings owned by ${safe(data.owner.name)} (${safe(data.owner.email)}). Existing listings only; no demo account is created.</p>`
        : '<p class="detail-description">The existing RENTIQUE Studio seed owner was not found. No demo account or listings were created.</p>';
      const emptyMessage = data.owner
        ? "No rental requests for RENTIQUE Studio listings."
        : "No RENTIQUE Studio listings or rental requests found.";
      adminPanel.innerHTML = `${ownerHeading}${renderRentals(data.rentals, emptyMessage)}`;
      return;
    }
    if (tab === "overview") {
      adminPanel.innerHTML = renderOverview(data);
      return;
    }
    if (tab === "reports") {
      const statusRows = Object.entries(data.rentalStatusCounts).map(([status, count]) => `<div class="report-status-row"><span>${safe(rentalLabel(status))}</span><strong>${count}</strong></div>`).join("");
      adminPanel.innerHTML = `<h2 class="admin-section-heading">Marketplace analytics</h2>${renderStats(data.stats)}<section class="admin-chart"><h2>Requests by status</h2>${statusRows || emptyTable("No rental activity yet.")}</section>${renderOverview(data).replace(renderStats(data.stats), "")}`;
      return;
    }
    if (tab === "categories") {
      adminPanel.innerHTML = renderCategories(data.categories);
      return;
    }
    if (tab === "deliveries") {
      adminPanel.innerHTML = renderDeliveries(data.rentals);
      return;
    }
    if (tab === "products") {
      adminCategories = (await adminApi("/api/admin/categories")).categories;
      adminPanel.innerHTML = renderProducts(data.products);
      return;
    }
    const renderer = { users: renderUsers, products: renderProducts, rentals: renderRentals, payments: renderPayments }[tab];
    adminPanel.innerHTML = renderer(data[tab]);
  } catch (error) {
    adminPanel.innerHTML = emptyTable(error.message);
  }
}

async function startAdmin() {
  if (!adminToken) return window.location.replace("/");
  try {
    const response = await adminApi("/api/auth/me");
    if (response.user.role !== "admin") return window.location.replace("/");
    await loadTab();
  } catch {
    window.location.replace("/");
  }
}

document.addEventListener("click", async (event) => {
  const tab = event.target.closest("[data-admin-tab]");
  if (tab) return loadTab(tab.dataset.adminTab);

  const userToggle = event.target.closest("[data-user-toggle]");
  const productToggle = event.target.closest("[data-product-toggle]");
  const productEdit = event.target.closest("[data-product-edit]");
  const productEditCancel = event.target.closest("[data-product-edit-cancel]");
  const productDelete = event.target.closest("[data-product-delete]");
  const categoryEdit = event.target.closest("[data-category-edit]");
  const categoryToggle = event.target.closest("[data-category-toggle]");
  const rentalAction = event.target.closest("[data-rental-action]");
  const deliveryStatus = event.target.closest("[data-delivery-status]");
  const refund = event.target.closest("[data-refund]");
  if (productEdit) {
    const product = adminProducts.find((item) => item._id === productEdit.dataset.productEdit);
    if (product) {
      if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
      productPreviewObjectUrl = "";
      renderProductEditor(product);
      document.querySelector("#product-edit-form").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }
  if (productEditCancel) {
    if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
    productPreviewObjectUrl = "";
    document.querySelector("#product-editor-host").innerHTML = "";
    return;
  }
  if (categoryEdit) {
    const form = document.querySelector("#category-form");
    if (form) {
      form.dataset.categoryId = categoryEdit.dataset.categoryEdit;
      form.elements.subcategories.value = categoryEdit.dataset.subcategories;
      form.elements.image.value = categoryEdit.dataset.image;
      form.elements.note.value = categoryEdit.dataset.note;
      form.querySelector('button[type="submit"]').textContent = "Save category changes";
      form.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }
  try {
    if (userToggle) {
      await adminApi(`/api/admin/users/${encodeURIComponent(userToggle.dataset.userToggle)}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: userToggle.dataset.active === "true" }),
      });
      showNotice("User account updated.");
    } else if (productToggle) {
      await adminApi(`/api/admin/products/${encodeURIComponent(productToggle.dataset.productToggle)}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: productToggle.dataset.active === "true" }),
      });
      showNotice("Listing visibility updated.");
    } else if (productDelete) {
      if (!window.confirm("Remove this listing from the marketplace? Rental and payment history will be preserved.")) return;
      await adminApi(`/api/admin/products/${encodeURIComponent(productDelete.dataset.productDelete)}`, { method: "DELETE" });
      showNotice("Listing removed. Rental and payment history was preserved.");
    } else if (categoryToggle) {
      await adminApi(`/api/admin/categories/${encodeURIComponent(categoryToggle.dataset.categoryToggle)}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: categoryToggle.dataset.active === "true" }),
      });
      showNotice("Category visibility updated.");
    } else if (rentalAction) {
      await adminApi(`/api/admin/rentals/${encodeURIComponent(rentalAction.dataset.id)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: rentalAction.dataset.rentalAction }),
      });
      showNotice(`Rental ${rentalAction.dataset.rentalAction}.`);
    } else if (deliveryStatus) {
      await adminApi(`/api/admin/deliveries/${encodeURIComponent(deliveryStatus.dataset.id)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: deliveryStatus.dataset.deliveryStatus }),
      });
      showNotice(`Delivery marked ${deliveryLabel(deliveryStatus.dataset.deliveryStatus)}.`);
    } else if (refund) {
      if (!window.confirm("Issue a full refund for this Razorpay TEST payment?")) return;
      await adminApi(`/api/admin/payments/${encodeURIComponent(refund.dataset.refund)}/refund`, { method: "POST" });
      showNotice("Test payment refunded.");
    } else {
      return;
    }
    await loadTab();
  } catch (error) {
    showNotice(error.message, true);
  }
});

document.addEventListener("submit", async (event) => {
  if (event.target.id === "product-edit-form") {
    event.preventDefault();
    const form = event.target;
    const submit = form.querySelector('button[type="submit"]');
    const file = form.elements.imageFile.files[0];
    const data = {
      name: form.elements.name.value.trim(),
      description: form.elements.description.value.trim(),
      category: form.elements.category.value,
      subcategory: form.elements.subcategory.value,
      pricePerDay: Number(form.elements.pricePerDay.value),
      available: form.elements.available.value === "true",
    };
    if (!file) data.image = form.elements.image.value.trim();
    submit.disabled = true;
    try {
      const id = encodeURIComponent(form.dataset.id);
      await adminApi(`/api/admin/products/${id}`, { method: "PATCH", body: JSON.stringify(data) });
      if (file) {
        await adminApi(`/api/admin/products/${id}/image`, {
          method: "POST",
          body: file,
          headers: { "Content-Type": file.type },
        });
      }
      if (productPreviewObjectUrl) URL.revokeObjectURL(productPreviewObjectUrl);
      productPreviewObjectUrl = "";
      showNotice("Listing changes saved.");
      await loadTab("products");
    } catch (error) {
      submit.disabled = false;
      showNotice(error.message, true);
    }
    return;
  }
  if (event.target.id !== "category-form") return;
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  data.subcategories = data.subcategories.split(",").map((item) => item.trim()).filter(Boolean);
  try {
    const id = form.dataset.categoryId;
    await adminApi(id ? `/api/admin/categories/${encodeURIComponent(id)}` : "/api/admin/categories", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(data),
    });
    delete form.dataset.categoryId;
    form.reset();
    form.querySelector('button[type="submit"]').textContent = "Add category";
    showNotice(id ? "Category updated." : "Category added.");
    await loadTab("categories");
  } catch (error) {
    showNotice(error.message, true);
  }
});

document.querySelector("#admin-logout").addEventListener("click", async () => {
  try {
    await adminApi("/api/auth/logout", { method: "POST" });
  } catch {
    // Local logout still clears the browser session if the server is unreachable.
  }
  localStorage.removeItem("rentique-token");
  window.location.replace("/");
});

startAdmin();
