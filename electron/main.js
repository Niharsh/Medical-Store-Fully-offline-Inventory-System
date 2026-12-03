const {
  app,
  BrowserWindow,
  Menu,
  ipcMain,
  dialog,
  shell,
} = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const net = require("net");
const { recognizePurchaseInvoice } = require("./purchaseInvoiceOcr");
// ensure correct resolution both during development (file system) and
// packaged inside app.asar
// compute path to database module in a packaging-friendly way
// during development __dirname points to electron/ folder, in production
// it points inside app.asar. app.getAppPath() returns the asar root path.
function resolveDatabasePath() {
  if (app.isPackaged) {
    // extraResources copies database/ to resources/database/
    // process.resourcesPath points to the resources/ folder
    const candidate = path.join(process.resourcesPath, "database", "db");
    console.log(
      "[electron] resolveDatabasePath (packaged) ->",
      candidate,
      "exists=",
      fs.existsSync(candidate + ".js"),
    );
    return candidate;
  } else {
    // Development: __dirname is electron/ folder
    const candidate = path.join(__dirname, "..", "database", "db");
    console.log(
      "[electron] resolveDatabasePath (dev) ->",
      candidate,
      "exists=",
      fs.existsSync(candidate + ".js"),
    );
    return candidate;
  }
}

const dbPath = resolveDatabasePath();
const db = require(dbPath);

let mainWindow;
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
app.commandLine.appendSwitch("disable-http-cache");
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

// Windows: set AppUserModelId for proper shortcuts & notifications
if (process.platform === "win32" && app.setAppUserModelId) {
  app.setAppUserModelId("com.choudharymedical.billing");
}

// Create the browser window
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
    icon: path.join(__dirname, "../unamed.ico"),
  });

  // Load Vite dev server in development
  if (!app.isPackaged) {
    const devUrl = "http://localhost:5173";
    console.log("[electron] Loading dev server:", devUrl);

    // Log preload path existence
    const preloadPath = path.join(__dirname, "preload.js");
    console.log(
      "[electron] preload path:",
      preloadPath,
      "exists=",
      fs.existsSync(preloadPath),
    );

    // Check TCP connectivity to the dev server port before loading
    const parsed = new URL(devUrl);
    const host = parsed.hostname;
    const port = parseInt(parsed.port, 10) || 80;

    const socket = new net.Socket();
    let connected = false;
    socket.setTimeout(3000);
    socket
      .once("connect", () => {
        connected = true;
        console.log(
          "[electron] TCP connection to",
          host + ":" + port,
          "succeeded",
        );
        socket.destroy();
        mainWindow
          .loadURL(devUrl)
          .catch((err) => console.error("[electron] loadURL error:", err));
        if (!app.isPackaged && process.env.OPEN_DEVTOOLS === "1") {
          mainWindow.webContents.openDevTools();
        }
      })
      .once("timeout", () => {
        console.warn(
          "[electron] TCP connection to",
          host + ":" + port,
          "timed out",
        );
        socket.destroy();
        // Still attempt to load - may fail but will surface did-fail-load
        mainWindow
          .loadURL(devUrl)
          .catch((err) => console.error("[electron] loadURL error:", err));
        if (!app.isPackaged && process.env.OPEN_DEVTOOLS === "1") {
          mainWindow.webContents.openDevTools();
        }
      })
      .once("error", (err) => {
        console.warn(
          "[electron] TCP connection error to",
          host + ":" + port,
          err && err.message,
        );
        // Attempt to load anyway to allow error events to be emitted
        mainWindow
          .loadURL(devUrl)
          .catch((err) => console.error("[electron] loadURL error:", err));
        if (!app.isPackaged && process.env.OPEN_DEVTOOLS === "1") {
          mainWindow.webContents.openDevTools();
        }
      })
      .connect({ host, port });
  } else {
    const prodFile = path.join(
      process.resourcesPath,
      "frontend",
      "dist",
      "index.html",
    );
    console.log(
      "[electron] prodFile:",
      prodFile,
      "exists:",
      fs.existsSync(prodFile),
    );

    mainWindow
      .loadFile(prodFile)
      .then(() => console.log("[electron] loadFile success"))
      .catch((err) => console.error("[electron] loadFile error:", err));
  }

  // Prevent external navigation in production
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (app.isPackaged) {
      event.preventDefault();
    }
  });

  // Helpful debug events to trace loading problems
  mainWindow.webContents.on("did-start-loading", () => {
    console.log("[electron] webContents did-start-loading");
  });

  mainWindow.webContents.on("dom-ready", () => {
    console.log("[electron] webContents dom-ready");
  });

  mainWindow.webContents.on("did-finish-load", () => {
    console.log("[electron] webContents did-finish-load");
  });

  mainWindow.webContents.on(
    "did-fail-load",
    (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      console.error("[electron] did-fail-load", {
        errorCode,
        errorDescription,
        validatedURL,
        isMainFrame,
      });
    },
  );

  mainWindow.webContents.on("crashed", () => {
    console.error("[electron] webContents crashed");
  });

  // Prevent new windows / external popups by default
  // Allow window.open() for invoice print popup, deny everything else
  mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // Allow the invoice print popup (opened with name 'invoice-print')
    if (frameName === "invoice-print") {
      console.log("[electron] Allowing print popup window");
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 750,
          height: 950,
          autoHideMenuBar: true,
          title: "Print Invoice",
          // ✅ No preload needed - popup is plain HTML only
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, "preload-print.js"),
          },
        },
      };
    }

    // Deny everything else (external URLs, unknown popups)
    console.log("[electron] Blocking popup for url:", url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// IPC: print-invoice
// Strategy: hidden BrowserWindow containing ONLY the invoice HTML.
//   • Avoids the @media print "body > * { display:none }" trap in the main window.
//   • Uses loadFile() on a temp file instead of data: URI (no 2 MB size cap).
//   • @media print rules stripped before CSS injection (they were written for
//     window.print() on the full React page — destructive in an isolated window).
// ─────────────────────────────────────────────────────────────────────────────
ipcMain.handle("print-invoice", async (event, invoiceId) => {
  let printWin = null; // always destroy on exit
  let tempHtmlPath = null; // always delete on exit

  try {
    console.log(
      "[ipc] print-invoice: starting hidden-window PDF generation...",
    );

    if (!mainWindow) throw new Error("Main window is not available");
    const numericInvoiceId = Number(invoiceId);
    if (!Number.isInteger(numericInvoiceId) || numericInvoiceId <= 0) {
      throw new Error("A valid invoice ID is required to save the PDF");
    }

    // ── 1. Pull rendered invoice HTML from the live React DOM ─────────────────
    // Target: <div id="invoice-print-area"> in InvoiceDetail.jsx
    const invoiceDocument = await mainWindow.webContents.executeJavaScript(`
      (function () {
        const el = document.getElementById('invoice-print-area');
        if (!el) throw new Error('invoice-print-area not found in DOM');
        const invoice = el.querySelector('.invoice-print.thermal-invoice');
        return {
          html: el.innerHTML,
          isMultiSection: invoice?.classList.contains('multi-section-invoice') || false,
        };
      })()
    `);
    const invoiceHTML = invoiceDocument?.html;
    const pageSize = invoiceDocument?.isMultiSection ? "A4" : "A5";

    if (!invoiceHTML || invoiceHTML.trim() === "") {
      throw new Error("invoice-print-area was empty — nothing to print");
    }
    console.log(
      "[ipc] print-invoice: invoice HTML captured, length:",
      invoiceHTML.length,
    );

    // ── 2. Collect all CSS active in the main window ──────────────────────────
    // Pass 1 — CSSStyleSheet rules (Vite-linked .css files)
    // Pass 2 — <style> tag textContent (Vite HMR injected styles, index.html)
    // cross-origin sheets (CDN fonts etc.) are silently skipped
    const allCSS = await mainWindow.webContents.executeJavaScript(`
      (function () {
        let css = '';

        for (const sheet of Array.from(document.styleSheets)) {
          try {
            for (const rule of Array.from(sheet.cssRules || [])) {
              css += rule.cssText + '\\n';
            }
          } catch (e) {
            // cross-origin sheet — skip
          }
        }

        for (const tag of Array.from(document.querySelectorAll('style'))) {
          css += tag.textContent + '\\n';
        }

        return css;
      })()
    `);
    console.log("[ipc] print-invoice: CSS captured, length:", allCSS.length);

    // ── 3. Strip @media print blocks ──────────────────────────────────────────
    // InvoicePrint.css contains  body > * { display:none !important }
    // inside @media print.  In the isolated hidden window there is no React,
    // no #root, no nav — those rules are not only useless, they would hide
    // the invoice content itself.  Remove every @media print { ... } block.
    const cssForPrint = allCSS.replace(
      /@media\s+print\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi,
      "",
    );
    console.log("[ipc] print-invoice: @media print blocks stripped");

    // ── 4. Build self-contained HTML document ─────────────────────────────────
    // Wrap injected HTML in the same class selectors InvoicePrint.css targets.
    const pageWidth = pageSize === "A4" ? "210mm" : "148mm";
    const htmlDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Invoice</title>
  <style>
    /* ── isolation reset ── */
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      width: ${pageWidth};
      margin: 0;
      padding: 0;
      background: #ffffff;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 13px;
      color: #000000;
    }
    .invoice-print-wrapper,
    .invoice-print {
      width: ${pageWidth};
    }
    .invoice-print.thermal-invoice {
      margin: 0;
      padding: 0;
      border: 0;
    }
    body.multi-section-invoice,
    body.multi-section-invoice .invoice-print-wrapper {
      width: 210mm;
    }
  </style>
  <style>
    /* ── all app styles (@media print blocks removed) ── */
    ${cssForPrint}
  </style>
  <style>
    @page { size: ${pageSize} portrait; margin: 0; }
  </style>
</head>
<body class="${pageSize === "A4" ? "multi-section-invoice" : ""}">
  <div class="invoice-print-wrapper">
    <div class="invoice-print">
      ${invoiceHTML}
    </div>
  </div>
</body>
</html>`;

    // ── 5. Write to temp file (no data: URI size limit) ───────────────────────
    tempHtmlPath = path.join(os.tmpdir(), `invoice_print_${Date.now()}.html`);
    fs.writeFileSync(tempHtmlPath, htmlDoc, "utf8");
    console.log("[ipc] print-invoice: temp HTML written to:", tempHtmlPath);

    // ── 6. Create hidden BrowserWindow ────────────────────────────────────────
    printWin = new BrowserWindow({
      show: false,
      width: 900, // wide enough for A4 portrait
      height: 1200,
      webPreferences: {
        javascript: true,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    await printWin.loadFile(tempHtmlPath);
    console.log("[ipc] print-invoice: hidden window loaded");

    // ── 7. Short layout settle delay ──────────────────────────────────────────
    // did-finish-load fires after parse; give fonts/tables time to lay out.
    await new Promise((resolve) => setTimeout(resolve, 300));

    // ── 8. Generate PDF from the clean isolated window ────────────────────────
    const pdfBuffer = await printWin.webContents.printToPDF({
      printBackground: true,
      pageSize,
      landscape: false,
      marginsType: 1, // 0 = default  1 = none  2 = minimum
      displayHeaderFooter: false,
    });
    console.log(
      "[ipc] print-invoice: PDF buffer generated, size:",
      pdfBuffer.length,
    );

    // ── 9. Destroy hidden window immediately ──────────────────────────────────
    printWin.destroy();
    printWin = null;

    // ── 10. Save PDF and open in default viewer ───────────────────────────────
    const invoicesDirectory = path.join(
      app.getPath("userData"),
      "Downloaded Invoices",
    );
    fs.mkdirSync(invoicesDirectory, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const pdfPath = path.join(
      invoicesDirectory,
      `Invoice-${numericInvoiceId}-${timestamp}.pdf`,
    );
    fs.writeFileSync(pdfPath, pdfBuffer);
    console.log("[ipc] print-invoice: PDF saved to:", pdfPath);

    const openError = await shell.openPath(pdfPath);
    if (openError) throw new Error(`shell.openPath failed: ${openError}`);

    console.log("[ipc] print-invoice: PDF opened in viewer successfully");
    return { success: true, pdfPath };
  } catch (err) {
    console.error("[ipc] print-invoice ERROR:", err.message);

    if (printWin && !printWin.isDestroyed()) {
      printWin.destroy();
    }

    return { success: false, message: err.message };
  } finally {
    // Always remove the intermediate HTML file; PDF file stays for the viewer.
    if (tempHtmlPath) {
      try {
        fs.unlinkSync(tempHtmlPath);
      } catch (_) {
        /* ignore */
      }
    }
  }
});

// IPC: add-product - insert product with batches into SQLite
ipcMain.handle("add-product", async (event, productData) => {
  try {
    console.log("[ipc] add-product: Received", {
      name: productData.name,
      batches: productData.batches?.length,
    });
    const savedProduct = await db.addProduct(productData);

    if (!savedProduct || !savedProduct.id || !savedProduct.name) {
      console.error(
        "[ipc] add-product: Invalid product returned:",
        savedProduct,
      );
      throw new Error("Server returned incomplete product data");
    }

    console.log("[ipc] add-product: Success -", {
      id: savedProduct.id,
      name: savedProduct.name,
      batches: savedProduct.batches?.length,
    });
    return {
      success: true,
      message: "Product added successfully",
      data: savedProduct,
    };
  } catch (err) {
    console.error("[ipc] add-product: ERROR -", err.message);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: get-products - fetch all products with batches from SQLite
ipcMain.handle("get-products", async (event) => {
  try {
    console.log("[ipc] get-products called");
    const products = await db.getProducts();
    console.log(
      "[ipc] get-products returned",
      products.length,
      "products with gst_rate:",
      products.slice(0, 3).map((p) => ({
        id: p.id,
        name: p.name,
        hsn: p.hsn,
        gst_rate: p.gst_rate,
        batchCount: p.batches?.length || 0,
      })),
    );
    return {
      success: true,
      message: "",
      data: { results: products, count: products.length },
    };
  } catch (err) {
    console.error("[ipc] get-products error:", err);
    return {
      success: false,
      message: err.message,
      data: { results: [], count: 0 },
    };
  }
});

// IPC: search-products - search products by name, generic_name, salt_composition
ipcMain.handle("search-products", async (event, query) => {
  try {
    console.log("[ipc] search-products called with query:", query);
    const results = await db.searchProducts(query);
    console.log("[ipc] search-products returned", results.length, "results");
    return { success: true, message: "", data: { results: results || [] } };
  } catch (err) {
    console.error("[ipc] search-products error:", err);
    return { success: false, message: err.message, data: { results: [] } };
  }
});

// IPC: update-product - update product and batches in SQLite
ipcMain.handle("update-product", async (event, productId, productData) => {
  try {
    console.log("[ipc] update-product called with id:", productId);
    const updatedProduct = await db.updateProduct(productId, productData);
    if (!updatedProduct || !updatedProduct.id) {
      console.error("[ipc] update-product: Incomplete product returned");
      throw new Error("Incomplete product data");
    }
    console.log("[ipc] update-product success");
    return { success: true, message: "", data: updatedProduct };
  } catch (err) {
    console.error("[ipc] update-product ERROR:", err.message);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: delete-product - delete product and related batches from SQLite
ipcMain.handle("delete-product", async (event, productId) => {
  try {
    console.log("[ipc] delete-product called with id:", productId);

    // Verify product exists before deletion
    const product = await db.getProductById(productId);
    if (!product) {
      throw new Error(`Product ${productId} not found`);
    }

    // Delete product (also deletes related batches due to transaction)
    await db.deleteProduct(productId);

    // Verify product was deleted
    const deletedProduct = await db.getProductById(productId);
    if (deletedProduct) {
      throw new Error(`Failed to delete product ${productId}`);
    }

    console.log("[ipc] delete-product successfully deleted id:", productId);
    return {
      success: true,
      message: `Product ${productId} deleted successfully`,
      data: { productId, success: true },
    };
  } catch (err) {
    console.error("[ipc] delete-product error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: add-wholesaler - insert wholesaler into SQLite
ipcMain.handle("add-wholesaler", async (event, wholesalerData) => {
  try {
    console.log("[ipc] add-wholesaler called with:", wholesalerData);
    const savedWholesaler = await db.addWholesaler(wholesalerData);
    console.log("[ipc] add-wholesaler saved:", savedWholesaler);
    return { success: true, message: "", data: savedWholesaler };
  } catch (err) {
    console.error("[ipc] add-wholesaler error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: get-wholesalers - fetch all wholesalers from SQLite
ipcMain.handle("get-wholesalers", async (event) => {
  try {
    console.log("[ipc] get-wholesalers called");
    const wholesalers = await db.getWholesalers();
    console.log(
      "[ipc] get-wholesalers returned",
      wholesalers.length,
      "wholesalers",
    );
    return {
      success: true,
      message: "",
      data: { results: wholesalers, count: wholesalers.length },
    };
  } catch (err) {
    console.error("[ipc] get-wholesalers error:", err);
    return {
      success: false,
      message: err.message,
      data: { results: [], count: 0 },
    };
  }
});

// IPC: update-wholesaler - update wholesaler in SQLite
ipcMain.handle("update-wholesaler", async (event, id, wholesalerData) => {
  try {
    console.log(
      "[ipc] update-wholesaler called with id:",
      id,
      "data:",
      wholesalerData,
    );
    const updatedWholesaler = await db.updateWholesaler(id, wholesalerData);
    console.log("[ipc] update-wholesaler updated:", updatedWholesaler);
    return { success: true, message: "", data: updatedWholesaler };
  } catch (err) {
    console.error("[ipc] update-wholesaler error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: delete-wholesaler - delete wholesaler from SQLite
ipcMain.handle("delete-wholesaler", async (event, id) => {
  try {
    console.log("[ipc] delete-wholesaler called with id:", id);
    await db.deleteWholesaler(id);
    console.log("[ipc] delete-wholesaler deleted id:", id);
    return { success: true, message: "", data: { success: true } };
  } catch (err) {
    console.error("[ipc] delete-wholesaler error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: get-settings - fetch shop settings from SQLite
ipcMain.handle("get-settings", async (event) => {
  try {
    console.log("[ipc] get-settings called");
    const settings = await db.getSettings();
    console.log("[ipc] get-settings returned:", settings);
    return { success: true, message: "", data: settings };
  } catch (err) {
    console.error("[ipc] get-settings error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: save-settings - insert or update shop settings in SQLite
ipcMain.handle("save-settings", async (event, settingsData) => {
  try {
    console.log("[ipc] save-settings called with:", settingsData);
    const saved = await db.saveSettings(settingsData);
    console.log("[ipc] save-settings saved:", saved);
    return { success: true, message: "", data: saved };
  } catch (err) {
    console.error("[ipc] save-settings error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: add-product-type - add a custom product type
ipcMain.handle("add-product-type", async (event, typeData) => {
  try {
    console.log("[ipc] add-product-type called with:", typeData);
    const newType = await db.addProductType(typeData);
    console.log("[ipc] add-product-type saved:", newType);
    return { success: true, message: "", data: newType };
  } catch (err) {
    console.error("[ipc] add-product-type error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: get-product-types - fetch all product types
ipcMain.handle("get-product-types", async (event) => {
  try {
    console.log("[ipc] get-product-types called");
    const types = await db.getProductTypes();
    console.log("[ipc] get-product-types returned", types.length, "types");
    return { success: true, message: "", data: types };
  } catch (err) {
    console.error("[ipc] get-product-types error:", err);
    return { success: false, message: err.message, data: [] };
  }
});

// IPC: delete-product-type - delete a custom product type
ipcMain.handle("delete-product-type", async (event, typeId) => {
  try {
    console.log("[ipc] delete-product-type called with id:", typeId);
    await db.deleteProductType(typeId);
    console.log("[ipc] delete-product-type deleted id:", typeId);
    return { success: true, message: "", data: { success: true } };
  } catch (err) {
    console.error("[ipc] delete-product-type error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: add-hsn-code - add a new HSN code
ipcMain.handle("add-hsn-code", async (event, hsnData) => {
  try {
    console.log("[ipc] add-hsn-code called with:", hsnData);
    const newHSN = await db.addHSNCode(hsnData);
    console.log("[ipc] add-hsn-code saved:", newHSN);
    return { success: true, message: "", data: newHSN };
  } catch (err) {
    console.error("[ipc] add-hsn-code error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: get-hsn-codes - fetch all HSN codes
ipcMain.handle("get-hsn-codes", async (event) => {
  try {
    console.log("[ipc] get-hsn-codes called");
    const codes = await db.getHSNCodes();
    console.log("[ipc] get-hsn-codes returned", codes.length, "codes");
    return { success: true, message: "", data: codes };
  } catch (err) {
    console.error("[ipc] get-hsn-codes error:", err);
    return { success: false, message: err.message, data: [] };
  }
});

// IPC: update-hsn-code - update an HSN code
ipcMain.handle("update-hsn-code", async (event, hsnCode, hsnData) => {
  try {
    console.log(
      "[ipc] update-hsn-code called with code:",
      hsnCode,
      "data:",
      hsnData,
    );
    const updated = await db.updateHSNCode(hsnCode, hsnData);
    console.log("[ipc] update-hsn-code updated:", updated);
    return { success: true, message: "", data: updated };
  } catch (err) {
    console.error("[ipc] update-hsn-code error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: delete-hsn-code - delete an HSN code
ipcMain.handle("delete-hsn-code", async (event, hsnCode) => {
  try {
    console.log("[ipc] delete-hsn-code called with code:", hsnCode);
    await db.deleteHSNCode(hsnCode);
    console.log("[ipc] delete-hsn-code deleted code:", hsnCode);
    return { success: true, message: "", data: { success: true } };
  } catch (err) {
    console.error("[ipc] delete-hsn-code error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: create-invoice - create an invoice with items and deduct stock
ipcMain.handle("create-invoice", async (event, invoiceData) => {
  try {
    console.log("[ipc] create-invoice called with:", invoiceData);
    const newInvoice = await db.createInvoice(invoiceData);
    console.log("[ipc] create-invoice created:", newInvoice);
    return { success: true, message: "", data: newInvoice };
  } catch (err) {
    console.error("[ipc] create-invoice error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: get-invoices - fetch all invoices with items
ipcMain.handle("get-invoices", async (event) => {
  try {
    console.log("[ipc] get-invoices called");
    const invoices = await db.getInvoices();
    console.log("[ipc] get-invoices returned", invoices.length, "invoices");
    return {
      success: true,
      message: "",
      data: { results: invoices, count: invoices.length },
    };
  } catch (err) {
    console.error("[ipc] get-invoices error:", err);
    return {
      success: false,
      message: err.message,
      data: { results: [], count: 0 },
    };
  }
});

// IPC: get-invoice-by-id - fetch a single invoice with items
ipcMain.handle("get-invoice-by-id", async (event, invoiceId) => {
  try {
    console.log("[ipc] get-invoice-by-id called with id:", invoiceId);
    const invoice = await db.getInvoiceById(invoiceId);
    if (!invoice) {
      return { success: false, message: "Invoice not found", data: null };
    }
    console.log("[ipc] get-invoice-by-id returned invoice:", invoiceId);
    return { success: true, message: "", data: invoice };
  } catch (err) {
    console.error("[ipc] get-invoice-by-id error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: delete-invoice - delete invoice and restore stock
ipcMain.handle("delete-invoice", async (event, invoiceId) => {
  try {
    console.log("[ipc] delete-invoice called with id:", invoiceId);
    await db.deleteInvoice(invoiceId);
    console.log("[ipc] delete-invoice deleted id:", invoiceId);
    return { success: true, message: "", data: { success: true } };
  } catch (err) {
    console.error("[ipc] delete-invoice error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: update-invoice - update invoice metadata
ipcMain.handle("update-invoice", async (event, invoiceId, invoiceData) => {
  try {
    console.log(
      "[ipc] update-invoice called with id:",
      invoiceId,
      "data:",
      invoiceData,
    );
    const updated = await db.updateInvoice(invoiceId, invoiceData);
    console.log("[ipc] update-invoice updated:", updated);
    return { success: true, message: "", data: updated };
  } catch (err) {
    console.error("[ipc] update-invoice error:", err);
    return { success: false, message: err.message, data: null };
  }
});

ipcMain.handle("update-invoice-payment", async (event, invoiceId, amountPaid) => {
  try {
    const updated = await db.updateInvoicePayment(invoiceId, amountPaid);
    return { success: true, message: "", data: updated };
  } catch (err) {
    console.error("[ipc] update-invoice-payment error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// ========== DASHBOARD IPC HANDLERS ==========

// IPC: get-dashboard-summary - fetch total products and invoices count
ipcMain.handle("get-dashboard-summary", async (event) => {
  try {
    console.log("[ipc] get-dashboard-summary called");
    const result = await db.getDashboardSummary();
    console.log("[ipc] get-dashboard-summary result:", result);
    return result;
  } catch (err) {
    console.error("[ipc] get-dashboard-summary error:", err);
    return {
      success: false,
      message: err.message,
      data: { totalProducts: 0, recentInvoices: 0 },
    };
  }
});

// IPC: get-low-stock-items - fetch products below minimum stock level
ipcMain.handle("get-low-stock-items", async (event) => {
  try {
    console.log("[ipc] get-low-stock-items called");
    const result = await db.getLowStockItems();
    console.log("[ipc] get-low-stock-items result:", result);
    return result;
  } catch (err) {
    console.error("[ipc] get-low-stock-items error:", err);
    return {
      success: false,
      message: err.message,
      data: { count: 0, low_stock_items: [] },
    };
  }
});

// IPC: get-expiry-overview - fetch batches expiring within N months
ipcMain.handle("get-expiry-overview", async (event, months = 1) => {
  try {
    console.log("[ipc] get-expiry-overview called with months:", months);
    const result = await db.getExpiryOverview(months);
    console.log("[ipc] get-expiry-overview result:", result);
    return result;
  } catch (err) {
    console.error("[ipc] get-expiry-overview error:", err);
    return { success: false, message: err.message, data: { batches: [] } };
  }
});

// IPC: get-sales-overview - fetch sales summary for period
ipcMain.handle("get-sales-overview", async (event, period = "month") => {
  try {
    console.log("[ipc] get-sales-overview called with period:", period);
    const result = await db.getSalesOverview(period);
    console.log("[ipc] get-sales-overview result:", result);
    return result;
  } catch (err) {
    console.error("[ipc] get-sales-overview error:", err);
    return {
      success: false,
      message: err.message,
      data: { total_sales: 0, total_paid: 0, total_due: 0, bill_count: 0 },
    };
  }
});

// IPC: get-purchase-overview - fetch purchase summary for period
ipcMain.handle("get-purchase-overview", async (event, period = "month") => {
  try {
    console.log("[ipc] get-purchase-overview called with period:", period);
    const result = await db.getPurchaseOverview(period);
    console.log("[ipc] get-purchase-overview result:", result);
    return result;
  } catch (err) {
    console.error("[ipc] get-purchase-overview error:", err);
    return {
      success: false,
      message: err.message,
      data: { total_purchases: 0, total_paid: 0, total_due: 0, bill_count: 0 },
    };
  }
});

// IPC: get-recent-invoices - fetch recent invoices
ipcMain.handle("get-recent-invoices", async (event, limit = 10) => {
  try {
    console.log("[ipc] get-recent-invoices called with limit:", limit);
    const result = await db.getRecentInvoices(limit);
    console.log("[ipc] get-recent-invoices result:", result);
    return result;
  } catch (err) {
    console.error("[ipc] get-recent-invoices error:", err);
    return { success: false, message: err.message, data: { invoices: [] } };
  }
});

// ========== PURCHASE BILL IPC HANDLERS ==========

// IPC: create-purchase-bill - create new purchase bill
ipcMain.handle("create-purchase-bill", async (event, billData) => {
  try {
    console.log("[ipc] create-purchase-bill called with data:", billData);
    const bill = await db.createPurchaseBill(billData);
    console.log("[ipc] create-purchase-bill created:", bill);
    return { success: true, message: "Purchase bill created", data: bill };
  } catch (err) {
    console.error("[ipc] create-purchase-bill error:", err);
    return { success: false, message: err.message, data: null };
  }
});

ipcMain.handle("recognize-purchase-invoice", async (event, imageVariants) => {
  try {
    if (!Array.isArray(imageVariants) || imageVariants.length > 2) {
      throw new Error("Provide one invoice image and an optional rotated copy");
    }
    for (const variant of imageVariants) {
      if (
        !variant?.bytes ||
        variant.bytes.byteLength === 0 ||
        variant.bytes.byteLength > 20 * 1024 * 1024
      ) {
        throw new Error("Invoice images must be smaller than 20 MB");
      }
    }

    const result = await recognizePurchaseInvoice(imageVariants);
    return { success: true, message: "", data: result };
  } catch (err) {
    console.error("[ipc] recognize-purchase-invoice error:", err);
    return { success: false, message: err.message, data: null };
  }
});

ipcMain.handle("create-purchase-bill-from-import", async (event, billData) => {
  try {
    const bill = await db.createPurchaseBillFromImport(billData);
    return { success: true, message: "Purchase bill and inventory saved", data: bill };
  } catch (err) {
    console.error("[ipc] create-purchase-bill-from-import error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: get-purchase-bills - fetch all purchase bills
ipcMain.handle("get-purchase-bills", async (event) => {
  try {
    console.log("[ipc] get-purchase-bills called");
    const bills = await db.getPurchaseBills();
    console.log("[ipc] get-purchase-bills result:", bills.length, "bills");
    return { success: true, message: "", data: { results: bills } };
  } catch (err) {
    console.error("[ipc] get-purchase-bills error:", err);
    return { success: false, message: err.message, data: { results: [] } };
  }
});

// IPC: update-purchase-bill - update purchase bill amount_paid and notes
ipcMain.handle("update-purchase-bill", async (event, billId, billData) => {
  try {
    console.log(
      "[ipc] update-purchase-bill called with id:",
      billId,
      "data:",
      billData,
    );
    const bill = await db.updatePurchaseBill(billId, billData);
    console.log("[ipc] update-purchase-bill updated:", bill);
    return { success: true, message: "Purchase bill updated", data: bill };
  } catch (err) {
    console.error("[ipc] update-purchase-bill error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: delete-purchase-bill - delete purchase bill
ipcMain.handle("delete-purchase-bill", async (event, billId) => {
  try {
    console.log("[ipc] delete-purchase-bill called with id:", billId);
    const result = await db.deletePurchaseBill(billId);
    console.log("[ipc] delete-purchase-bill deleted id:", billId);
    return { success: true, message: "Purchase bill deleted", data: result };
  } catch (err) {
    console.error("[ipc] delete-purchase-bill error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// ========== CUSTOMER IPC HANDLERS ==========

// IPC: save-customer - save or update customer details
ipcMain.handle("save-customer", async (event, customerData) => {
  try {
    console.log("[ipc] save-customer called with data:", customerData);
    const customerId = await db.saveCustomer(customerData);
    console.log("[ipc] save-customer successful, id:", customerId);
    return {
      success: true,
      message: "Customer saved",
      data: { id: customerId },
    };
  } catch (err) {
    console.error("[ipc] save-customer error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: get-customers - fetch all customers
ipcMain.handle("get-customers", async (event) => {
  try {
    console.log("[ipc] get-customers called");
    const customers = await db.getCustomers();
    console.log("[ipc] get-customers result:", customers.length, "customers");
    return { success: true, message: "", data: { customers } };
  } catch (err) {
    console.error("[ipc] get-customers error:", err);
    return { success: false, message: err.message, data: { customers: [] } };
  }
});

ipcMain.handle("get-customer-directory", async () => {
  try {
    const customers = await db.getCustomerDirectory();
    return { success: true, message: "", data: { customers } };
  } catch (err) {
    console.error("[ipc] get-customer-directory error:", err);
    return { success: false, message: err.message, data: { customers: [] } };
  }
});

ipcMain.handle("update-customer", async (event, customerId, customerData) => {
  try {
    const customer = await db.updateCustomer(customerId, customerData);
    return { success: true, message: "Customer updated", data: { customer } };
  } catch (err) {
    console.error("[ipc] update-customer error:", err);
    return { success: false, message: err.message, data: null };
  }
});

ipcMain.handle("open-whatsapp", async (event, phone) => {
  const phoneDigits = String(phone || "").replace(/\D/g, "");
  if (phoneDigits.length < 8 || phoneDigits.length > 15) {
    return { success: false, message: "Enter a valid phone number first" };
  }

  try {
    await shell.openExternal(`https://wa.me/${phoneDigits}`);
    return { success: true };
  } catch (err) {
    console.error("[ipc] open-whatsapp error:", err);
    return { success: false, message: err.message };
  }
});

ipcMain.handle("call-customer", async (event, phone) => {
  const phoneDigits = String(phone || "").replace(/\D/g, "");
  if (phoneDigits.length < 8 || phoneDigits.length > 15) {
    return { success: false, message: "Enter a valid phone number first" };
  }

  try {
    await shell.openExternal(`tel:${phoneDigits}`);
    return { success: true };
  } catch (err) {
    console.error("[ipc] call-customer error:", err);
    return { success: false, message: err.message };
  }
});

// IPC: get-customer-by-id - fetch customer details
ipcMain.handle("get-customer-by-id", async (event, customerId) => {
  try {
    console.log("[ipc] get-customer-by-id called with id:", customerId);
    const customer = await db.getCustomerById(customerId);
    console.log(
      "[ipc] get-customer-by-id result:",
      customer ? "found" : "not found",
    );
    return { success: true, message: "", data: { customer } };
  } catch (err) {
    console.error("[ipc] get-customer-by-id error:", err);
    return { success: false, message: err.message, data: { customer: null } };
  }
});

// IPC: delete-customer - delete customer record
ipcMain.handle("delete-customer", async (event, customerId) => {
  try {
    console.log("[ipc] delete-customer called with id:", customerId);
    await db.deleteCustomer(customerId);
    console.log("[ipc] delete-customer successful");
    return {
      success: true,
      message: "Customer deleted",
      data: { id: customerId },
    };
  } catch (err) {
    console.error("[ipc] delete-customer error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// IPC: search-customers - search customers by name or phone
ipcMain.handle("search-customers", async (event, searchQuery) => {
  try {
    console.log("[ipc] search-customers called with query:", searchQuery);
    const customers = await db.searchCustomers(searchQuery);
    console.log("[ipc] search-customers found:", customers.length, "results");
    return { success: true, message: "", data: { customers } };
  } catch (err) {
    console.error("[ipc] search-customers error:", err);
    return { success: false, message: err.message, data: { customers: [] } };
  }
});

// ========== AUTHENTICATION IPC HANDLERS ==========

// IPC: check-owner-exists - check if owner account exists
ipcMain.handle("check-owner-exists", async (event) => {
  try {
    const exists = await db.ownerExists();
    console.log("[ipc] check-owner-exists:", exists);
    return { success: true, data: { exists } };
  } catch (err) {
    console.error("[ipc] check-owner-exists error:", err);
    return { success: false, message: err.message, data: { exists: false } };
  }
});

// IPC: verify-owner-exists - verify specific owner exists by username (session restoration)
ipcMain.handle("verify-owner-exists", async (event, username) => {
  try {
    console.log("[ipc] verify-owner-exists called for username:", username);
    const owner = await db.verifyOwnerByUsername(username);
    const exists = owner !== null;
    console.log(
      "[ipc] verify-owner-exists:",
      exists ? "verified" : "not found",
    );
    return { success: true, data: { exists, owner: owner || null } };
  } catch (err) {
    console.error("[ipc] verify-owner-exists error:", err);
    return {
      success: false,
      message: err.message,
      data: { exists: false, owner: null },
    };
  }
});

// IPC: register-owner - create new owner account
ipcMain.handle(
  "register-owner",
  async (event, username, email, password, firstName, lastName) => {
    try {
      console.log("[ipc] register-owner called for username:", username);
      const owner = await db.registerOwner(
        username,
        email,
        password,
        firstName,
        lastName,
      );
      console.log("[ipc] register-owner successful");
      return { success: true, data: owner };
    } catch (err) {
      console.error("[ipc] register-owner error:", err);
      return { success: false, message: err.message, data: null };
    }
  },
);

// IPC: login-owner - authenticate owner with username/email and password
ipcMain.handle("login-owner", async (event, username, password) => {
  try {
    console.log("[ipc] login-owner called for username:", username);
    const owner = await db.loginOwner(username, password);
    console.log("[ipc] login-owner successful");
    return { success: true, data: owner };
  } catch (err) {
    console.error("[ipc] login-owner error:", err);
    return {
      success: false,
      message: err.message || "Login failed",
      data: null,
    };
  }
});

ipcMain.handle("rotate-owner-recovery-key", async (event, currentPassword) => {
  try {
    const recoveryKey = await db.rotateOwnerRecoveryKey(currentPassword);
    return { success: true, data: { recoveryKey } };
  } catch (err) {
    console.error("[ipc] rotate-owner-recovery-key error:", err);
    return { success: false, message: err.message, data: null };
  }
});

ipcMain.handle(
  "reset-owner-password-with-recovery-key",
  async (event, recoveryKey, newPassword) => {
    try {
      const result = await db.resetOwnerPasswordWithRecoveryKey(
        recoveryKey,
        newPassword,
      );
      return { success: true, data: result };
    } catch (err) {
      console.error("[ipc] reset-owner-password-with-recovery-key error:", err);
      return { success: false, message: err.message, data: null };
    }
  },
);

// IPC: get-owner - get current owner information
ipcMain.handle("get-owner", async (event) => {
  try {
    const owner = await db.getOwner();
    console.log("[ipc] get-owner:", owner ? owner.username : "none");
    return { success: true, data: owner };
  } catch (err) {
    console.error("[ipc] get-owner error:", err);
    return { success: false, message: err.message, data: null };
  }
});

// ========== DATABASE BACKUP/RESTORE IPC HANDLERS ==========

// IPC: backup-database - Manual backup of SQLite database
ipcMain.handle("backup-database", async (event) => {
  try {
    console.log("[ipc] backup-database triggered");
    const userDataPath = app.getPath("userData");
    const dbPath = path.join(userDataPath, "medical_store.db");

    // Check if database file exists
    if (!fs.existsSync(dbPath)) {
      throw new Error("Database file not found");
    }

    // Generate default filename with current date
    const now = new Date();
    const dateStr = now.toISOString().split("T")[0]; // YYYY-MM-DD
    const defaultFilename = `medical_store_backup_${dateStr}.db`;

    // Show save dialog
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Backup Database",
      defaultPath: defaultFilename,
      filters: [
        { name: "SQLite Database", extensions: ["db"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });

    if (result.canceled || !result.filePath) {
      console.log("[ipc] backup-database canceled by user");
      return { success: false, message: "Backup cancelled" };
    }

    // Copy database file to selected location
    await new Promise((resolve, reject) => {
      fs.copyFile(dbPath, result.filePath, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    console.log("[ipc] backup-database successful:", result.filePath);
    return {
      success: true,
      message: `Database backed up to ${result.filePath}`,
    };
  } catch (err) {
    console.error("[ipc] backup-database error:", err);
    return { success: false, message: err.message };
  }
});

// IPC: restore-database - Restore database from backup file
ipcMain.handle("restore-database", async (event) => {
  let databaseClosed = false;

  try {
    console.log("[ipc] restore-database triggered");
    const userDataPath = app.getPath("userData");
    const dbPath = path.join(userDataPath, "medical_store.db");

    // Show open dialog to select backup file
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Restore Database",
      filters: [
        { name: "SQLite Database", extensions: ["db"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });

    if (result.canceled || !result.filePaths.length) {
      console.log("[ipc] restore-database canceled by user");
      return { success: false, message: "Restore cancelled" };
    }

    const backupPath = result.filePaths[0];

    // Verify backup file exists
    if (!fs.existsSync(backupPath)) {
      throw new Error("Selected backup file not found");
    }

    // Close database connection before restore
    console.log("[ipc] closing database connection for restore");
    await db.closeDatabase();
    databaseClosed = true;

    // Replace current database with backup
    await new Promise((resolve, reject) => {
      fs.copyFile(backupPath, dbPath, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    console.log("[ipc] restore-database successful, relaunching app");

    // Let Electron send the IPC response before shutting down the renderer.
    setTimeout(() => {
      app.relaunch();
      app.exit(0);
    }, 500);

    return { success: true, message: "Database restored, app will restart" };
  } catch (err) {
    console.error("[ipc] restore-database error:", err);
    if (databaseClosed) {
      try {
        await db.initializeDatabase();
      } catch (reopenErr) {
        console.error(
          "[ipc] failed to reopen database after restore error:",
          reopenErr,
        );
        return {
          success: false,
          message: `${err.message}. The database could not be reopened; please restart the app.`,
        };
      }
    }
    return { success: false, message: err.message };
  }
});

// Receive renderer-side error logs forwarded from preload
ipcMain.on("renderer-error", (event, info) => {
  console.error("[renderer-error] forwarded from renderer:", info);
});

// App lifecycle
app.whenReady().then(async () => {
  try {
    const legacyUserDataPath = app.getPath("userData");
    const stableUserDataPath = path.join(
      app.getPath("appData"),
      "Choudhary Medical Store",
    );
    app.setPath("userData", stableUserDataPath);
    fs.mkdirSync(stableUserDataPath, { recursive: true });

    const stableDatabasePath = path.join(
      stableUserDataPath,
      "medical_store.db",
    );
    const legacyDataPaths = [
      legacyUserDataPath,
      path.join(app.getPath("appData"), app.getName()),
      path.join(app.getPath("appData"), "choudhary-medical-store"),
      path.join(app.getPath("appData"), "Choudhary Medical Store"),
    ];
    const legacyDataPath = legacyDataPaths.find((candidate) =>
      path.resolve(candidate).toLowerCase() !==
        path.resolve(stableUserDataPath).toLowerCase() &&
      fs.existsSync(path.join(candidate, "medical_store.db")),
    );

    if (!fs.existsSync(stableDatabasePath) && legacyDataPath) {
      const legacyDatabasePath = path.join(legacyDataPath, "medical_store.db");
      const legacyWalPath = `${legacyDatabasePath}-wal`;
      const stableWalPath = `${stableDatabasePath}-wal`;
      const legacyJournalPath = `${legacyDatabasePath}-journal`;
      const stableJournalPath = `${stableDatabasePath}-journal`;
      if (fs.existsSync(legacyWalPath)) {
        fs.copyFileSync(legacyWalPath, stableWalPath);
      }
      if (fs.existsSync(legacyJournalPath)) {
        fs.copyFileSync(legacyJournalPath, stableJournalPath);
      }

      const migrationPath = `${stableDatabasePath}.migrating`;
      fs.copyFileSync(legacyDatabasePath, migrationPath);
      fs.renameSync(migrationPath, stableDatabasePath);
      console.log(
        "[electron] Migrated database from",
        legacyDatabasePath,
        "to",
        stableDatabasePath,
      );
    }

    await db.initializeDatabase();
    console.log(
      "[electron] Database initialized successfully at:",
      stableDatabasePath,
    );
  } catch (err) {
    console.error("[electron] Failed to initialize persistent data:", err);
    dialog.showErrorBox(
      "Medical Store data could not be opened",
      `The database was not changed. Please check the data folder and try again.\n\n${err.message}`,
    );
    app.quit();
    return;
  }

  // Create main application window
  console.log("[electron] Creating main application window...");
  createWindow();

  createMenu();
});

app.on("window-all-closed", async () => {
  // Auto-backup database before exit
  try {
    const userDataPath = app.getPath("userData");
    const dbPath = path.join(userDataPath, "medical_store.db");
    const backupsDir = path.join(userDataPath, "backups");

    if (fs.existsSync(dbPath)) {
      if (!fs.existsSync(backupsDir)) {
        fs.mkdirSync(backupsDir, { recursive: true });
      }

      const now = new Date();
      const timestamp = now.toISOString().replace(/[:.]/g, "-").split("Z")[0];
      const backupFilename = `auto_backup_${timestamp}.db`;
      const backupPath = path.join(backupsDir, backupFilename);

      await new Promise((resolve, reject) => {
        fs.copyFile(dbPath, backupPath, (err) => {
          if (err) {
            console.error("[auto-backup] Failed to create backup:", err);
            reject(err);
          } else {
            console.log("[auto-backup] Created backup:", backupPath);
            resolve();
          }
        });
      });

      const files = fs
        .readdirSync(backupsDir)
        .filter((file) => file.startsWith("auto_backup_"))
        .map((file) => ({
          name: file,
          path: path.join(backupsDir, file),
          time: fs.statSync(path.join(backupsDir, file)).mtime.getTime(),
        }))
        .sort((a, b) => b.time - a.time);

      if (files.length > 7) {
        for (let i = 7; i < files.length; i++) {
          try {
            fs.unlinkSync(files[i].path);
            console.log("[auto-backup] Deleted old backup:", files[i].name);
          } catch (err) {
            console.warn("[auto-backup] Failed to delete old backup:", err);
          }
        }
      }
    }
  } catch (err) {
    console.error("[auto-backup] Error during auto-backup:", err);
  }

  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// App menu
function createMenu() {
  // In production keep menu minimal so app feels native. Devs still get tools in dev mode
  const template = [
    {
      label: "File",
      submenu: [
        {
          label: "Exit",
          accelerator: "CmdOrCtrl+Q",
          click: () => app.quit(),
        },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
      ],
    },
  ];

  // In dev allow View menu for reload/devtools
  if (!app.isPackaged) {
    template.push({
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
      ],
    });
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Safety
process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
});
