const { contextBridge, ipcRenderer } = require("electron");

console.log("Preload loaded successfully");

contextBridge.exposeInMainWorld("electron", {
  platform: process.platform,
  arch: process.arch,
  // ✅ REMOVED: print - no longer needed
});

contextBridge.exposeInMainWorld("api", {
  // Authentication
  checkOwnerExists: () => ipcRenderer.invoke("check-owner-exists"),
  verifyOwnerExists: (username) =>
    ipcRenderer.invoke("verify-owner-exists", username),
  registerOwner: (username, email, password, firstName, lastName) =>
    ipcRenderer.invoke(
      "register-owner",
      username,
      email,
      password,
      firstName,
      lastName,
    ),
  loginOwner: (username, password) =>
    ipcRenderer.invoke("login-owner", username, password),
  rotateOwnerRecoveryKey: (currentPassword) =>
    ipcRenderer.invoke("rotate-owner-recovery-key", currentPassword),
  resetOwnerPasswordWithRecoveryKey: (recoveryKey, newPassword) =>
    ipcRenderer.invoke(
      "reset-owner-password-with-recovery-key",
      recoveryKey,
      newPassword,
    ),
  getOwner: () => ipcRenderer.invoke("get-owner"),

  // Database Management
  backupDatabase: () => ipcRenderer.invoke("backup-database"),
  restoreDatabase: () => ipcRenderer.invoke("restore-database"),

  // Products
  addProduct: (productData) => ipcRenderer.invoke("add-product", productData),
  getProducts: () => ipcRenderer.invoke("get-products"),
  searchProducts: (query) => ipcRenderer.invoke("search-products", query),
  updateProduct: (productId, productData) =>
    ipcRenderer.invoke("update-product", productId, productData),
  deleteProduct: (productId) => ipcRenderer.invoke("delete-product", productId),

  // Wholesalers
  addWholesaler: (wholesalerData) =>
    ipcRenderer.invoke("add-wholesaler", wholesalerData),
  getWholesalers: () => ipcRenderer.invoke("get-wholesalers"),
  updateWholesaler: (id, wholesalerData) =>
    ipcRenderer.invoke("update-wholesaler", id, wholesalerData),
  deleteWholesaler: (id) => ipcRenderer.invoke("delete-wholesaler", id),

  // Settings
  getSettings: () => ipcRenderer.invoke("get-settings"),
  saveSettings: (settingsData) =>
    ipcRenderer.invoke("save-settings", settingsData),

  // Product Types
  addProductType: (typeData) =>
    ipcRenderer.invoke("add-product-type", typeData),
  getProductTypes: () => ipcRenderer.invoke("get-product-types"),
  deleteProductType: (typeId) =>
    ipcRenderer.invoke("delete-product-type", typeId),

  // HSN Codes
  addHSNCode: (hsnData) => ipcRenderer.invoke("add-hsn-code", hsnData),
  getHSNCodes: () => ipcRenderer.invoke("get-hsn-codes"),
  updateHSNCode: (hsnCode, hsnData) =>
    ipcRenderer.invoke("update-hsn-code", hsnCode, hsnData),
  deleteHSNCode: (hsnCode) => ipcRenderer.invoke("delete-hsn-code", hsnCode),

  // Invoices
  createInvoice: (invoiceData) =>
    ipcRenderer.invoke("create-invoice", invoiceData),
  getInvoices: () => ipcRenderer.invoke("get-invoices"),
  getInvoiceById: (invoiceId) =>
    ipcRenderer.invoke("get-invoice-by-id", invoiceId),
  deleteInvoice: (invoiceId) => ipcRenderer.invoke("delete-invoice", invoiceId),
  updateInvoice: (invoiceId, invoiceData) =>
    ipcRenderer.invoke("update-invoice", invoiceId, invoiceData),
  updateInvoicePayment: (invoiceId, amountPaid) =>
    ipcRenderer.invoke("update-invoice-payment", invoiceId, amountPaid),
  printInvoice: (invoiceId) =>
    ipcRenderer.invoke("print-invoice", invoiceId),

  // Customers
  saveCustomer: (customerData) =>
    ipcRenderer.invoke("save-customer", customerData),
  getCustomers: () => ipcRenderer.invoke("get-customers"),
  getCustomerDirectory: () => ipcRenderer.invoke("get-customer-directory"),
  updateCustomer: (customerId, customerData) =>
    ipcRenderer.invoke("update-customer", customerId, customerData),
  openWhatsApp: (phone) => ipcRenderer.invoke("open-whatsapp", phone),
  callCustomer: (phone) => ipcRenderer.invoke("call-customer", phone),
  getCustomerById: (customerId) =>
    ipcRenderer.invoke("get-customer-by-id", customerId),
  deleteCustomer: (customerId) =>
    ipcRenderer.invoke("delete-customer", customerId),
  searchCustomers: (searchQuery) =>
    ipcRenderer.invoke("search-customers", searchQuery),

  // Dashboard
  getDashboardSummary: () => ipcRenderer.invoke("get-dashboard-summary"),
  getLowStockItems: () => ipcRenderer.invoke("get-low-stock-items"),
  getExpiryOverview: (months) =>
    ipcRenderer.invoke("get-expiry-overview", months),
  getSalesOverview: (period) =>
    ipcRenderer.invoke("get-sales-overview", period),
  getPurchaseOverview: (period) =>
    ipcRenderer.invoke("get-purchase-overview", period),
  getRecentInvoices: (limit) =>
    ipcRenderer.invoke("get-recent-invoices", limit),

  // Purchase Bills
  createPurchaseBill: (billData) =>
    ipcRenderer.invoke("create-purchase-bill", billData),
  recognizePurchaseInvoice: (imageVariants) =>
    ipcRenderer.invoke("recognize-purchase-invoice", imageVariants),
  createPurchaseBillFromImport: (billData) =>
    ipcRenderer.invoke("create-purchase-bill-from-import", billData),
  getPurchaseBills: () => ipcRenderer.invoke("get-purchase-bills"),
  updatePurchaseBill: (billId, billData) =>
    ipcRenderer.invoke("update-purchase-bill", billId, billData),
  deletePurchaseBill: (billId) =>
    ipcRenderer.invoke("delete-purchase-bill", billId),
});

// ✅ REMOVED: window.print override - was breaking popup print

// Forward renderer errors to main
window.addEventListener("error", (e) => {
  try {
    ipcRenderer.send("renderer-error", {
      message: e.message,
      filename: e.filename,
      lineno: e.lineno,
      colno: e.colno,
      stack: e.error && e.error.stack,
    });
  } catch (err) {
    console.error("preload: failed to forward renderer error", err);
  }
});

window.addEventListener("unhandledrejection", (e) => {
  try {
    const reason = e.reason;
    ipcRenderer.send("renderer-error", {
      message: reason && reason.message ? reason.message : String(reason),
      stack: reason && reason.stack ? reason.stack : undefined,
    });
  } catch (err) {
    console.error("preload: failed to forward unhandledrejection", err);
  }
});
