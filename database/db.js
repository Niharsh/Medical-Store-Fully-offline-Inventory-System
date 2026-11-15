// Database layer migrated from sqlite3 callbacks/promises to better-sqlite3
// All operations now use synchronous prepared statements and run in Electron main process only.
// Callers may still use async/await but the underlying calls are synchronous.

// Note: better-sqlite3 is a native module and must be properly included in the Electron build process.
// Make sure to install it with npm and configure electron-builder to include it in the final package.
// In development, it should work out of the box. In production, ensure that the asar packaging does not break the native module loading.
const path = require("path");
const fs = require("fs");
const { app } = require("electron");

let Database;
try {
  if (process.resourcesPath) {
    const unpackedPath = path.join(
      process.resourcesPath,
      "app.asar.unpacked",
      "node_modules",
      "better-sqlite3",
    );
    if (fs.existsSync(unpackedPath)) {
      Database = require(unpackedPath);
      console.log(
        "[db] Loaded better-sqlite3 from asar.unpacked:",
        unpackedPath,
      );
    } else {
      Database = require("better-sqlite3");
      console.log("[db] Loaded better-sqlite3 from node_modules (fallback)");
    }
  } else {
    Database = require("better-sqlite3");
    console.log("[db] Loaded better-sqlite3 from node_modules (dev)");
  }
} catch (err) {
  console.error("[db] Failed to load better-sqlite3:", err.message);
  throw err;
}

let db = null;

// simple synchronous wrappers around better-sqlite3
function run(sql, params = []) {
  const stmt = db.prepare(sql);
  const info = stmt.run(...params);
  // mimic sqlite3 API for compatibility
  return { lastID: info.lastInsertRowid, changes: info.changes };
}

function get(sql, params = []) {
  const stmt = db.prepare(sql);
  return stmt.get(...params);
}

function all(sql, params = []) {
  const stmt = db.prepare(sql);
  return stmt.all(...params);
}

// Execute raw SQL (e.g. PRAGMA, BEGIN/COMMIT)
function exec(sql) {
  return db.exec(sql);
}

async function initializeDatabase() {
  if (db) return db;

  const dbPath = path.join(app.getPath("userData"), "medical_store.db");
  console.log("[database] Initializing better-sqlite3 at:", dbPath);

  try {
    db = new Database(dbPath);
  } catch (err) {
    console.error("[database] Failed to open database:", err);
    db = null;
    throw err;
  }

  // enable foreign key constraints
  db.pragma("foreign_keys = ON");
  console.log("[database] Foreign key constraints enabled");

  // Create tables sequentially
  await run(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      product_type TEXT NOT NULL,
      hsn TEXT,
      generic_name TEXT,
      manufacturer TEXT,
      salt_composition TEXT,
      min_stock_level INTEGER DEFAULT 10,
      unit TEXT DEFAULT 'pc',
      description TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Check if batches table exists with old schema
  const batchesCheck = await get(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='batches'",
  );

  if (!batchesCheck) {
    // Create batches table with composite UNIQUE constraint (product_id, batch_number)
    await run(`
      CREATE TABLE batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        batch_number TEXT NOT NULL,
        mrp REAL NOT NULL,
        selling_rate REAL NOT NULL,
        cost_price REAL NOT NULL,
        quantity INTEGER NOT NULL,
        expiry_date TEXT,
        wholesaler_id INTEGER,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id),
        UNIQUE(product_id, batch_number)
      )
    `);
  } else if (batchesCheck.sql.includes("batch_number TEXT NOT NULL UNIQUE")) {
    console.log(
      "[database] Migrating batches table to fix UNIQUE constraint...",
    );
    // Migrate old schema - drop & recreate
    try {
      await run("DROP TABLE IF EXISTS batches");
      await run(`
        CREATE TABLE batches (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id INTEGER NOT NULL,
          batch_number TEXT NOT NULL,
          mrp REAL NOT NULL,
          selling_rate REAL NOT NULL,
          cost_price REAL NOT NULL,
          quantity INTEGER NOT NULL,
          expiry_date TEXT,
          wholesaler_id INTEGER,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (product_id) REFERENCES products(id),
          UNIQUE(product_id, batch_number)
        )
      `);
      console.log("[database] Schema migration completed");
    } catch (err) {
      console.warn("[database] Could not migrate schema:", err.message);
    }
  }

  await run(`
    CREATE TABLE IF NOT EXISTS wholesalers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      contactNumber TEXT,
      gstNumber TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS shop_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shop_name TEXT,
      owner_name TEXT,
      phone TEXT,
      address TEXT,
      gst_number TEXT,
      dl_number TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS product_types (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      is_default INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS hsn_codes (
      hsn_code TEXT PRIMARY KEY,
      description TEXT,
      gst_rate REAL NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Add product_name column to invoice_items if it doesn't exist
  try {
    await run("ALTER TABLE invoice_items ADD COLUMN product_name TEXT");
  } catch (err) {
    // Column likely already exists, ignore error
  }

  // Add expiry_date column to invoice_items if it doesn't exist
  try {
    await run("ALTER TABLE invoice_items ADD COLUMN expiry_date TEXT");
  } catch (err) {
    // Column likely already exists, ignore error
  }

  // Fix: Ensure quantity column exists and has proper values
  // Some older invoices might have NULL or 0 quantities
  try {
    // Try to update any NULL quantities to 0 (to identify incomplete records)
    await run(
      "UPDATE invoice_items SET quantity = COALESCE(quantity, 0) WHERE quantity IS NULL",
    );
    console.log("[database] Fixed NULL quantities in invoice_items");
  } catch (err) {
    // Column might not exist in very old databases, but schema requires it
    console.log("[database] Quantity column already properly initialized");
  }

  await run(`
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_name TEXT NOT NULL,
      customer_phone TEXT,
      customer_dl_number TEXT,
      customer_address TEXT,
      notes TEXT,
      discount_percent REAL DEFAULT 0,
      total_amount REAL NOT NULL,
      amount_paid REAL NOT NULL DEFAULT 0,
      amount_due REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const invoiceColumns = await all("PRAGMA table_info(invoices)");
  const hasAmountPaid = invoiceColumns.some((column) => column.name === "amount_paid");
  const hasAmountDue = invoiceColumns.some((column) => column.name === "amount_due");
  if (!hasAmountPaid) {
    await run(
      "ALTER TABLE invoices ADD COLUMN amount_paid REAL NOT NULL DEFAULT 0",
    );
    await run("UPDATE invoices SET amount_paid = total_amount");
  }
  if (!hasAmountDue) {
    await run(
      "ALTER TABLE invoices ADD COLUMN amount_due REAL NOT NULL DEFAULT 0",
    );
    await run(
      "UPDATE invoices SET amount_due = MAX(total_amount - amount_paid, 0)",
    );
  }

  await run(`
    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      batch_number TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      original_selling_rate REAL NOT NULL,
      selling_rate REAL NOT NULL,
      mrp REAL,
      hsn_code TEXT,
      discount_percent REAL DEFAULT 0,
      gst_percent REAL DEFAULT 0,
      is_return INTEGER DEFAULT 0,
      return_reason TEXT,
      subtotal REAL NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS purchase_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bill_number TEXT,
      purchase_date TEXT,
      wholesaler_id INTEGER NOT NULL,
      total_amount REAL NOT NULL,
      amount_paid REAL DEFAULT 0,
      amount_due REAL,
      payment_status TEXT DEFAULT 'unpaid',
      notes TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (wholesaler_id) REFERENCES wholesalers(id)
    );
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS purchase_bill_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_bill_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      hsn TEXT,
      batch_number TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      mrp REAL NOT NULL,
      cost_price REAL NOT NULL,
      selling_rate REAL NOT NULL,
      scheme_percent REAL,
      scheme_amount REAL,
      taxable_amount REAL,
      gst_percent REAL,
      net_amount REAL,
      expiry_date TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (purchase_bill_id) REFERENCES purchase_bills(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  // Customer management for billing
  // Check if customers table exists with old/incomplete schema
  const customersCheck = await get(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='customers'",
  );

  if (!customersCheck) {
    // Create customers table with all required columns
    await run(`
      CREATE TABLE customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT,
        dl_number TEXT,
        address TEXT,
        review_note TEXT,
        is_frequent INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(name, phone)
      );
    `);
    console.log("[database] Created customers table");
  } else {
    // Migrate existing table - add missing columns and rename if needed
    const tableInfo = await all("PRAGMA table_info(customers)");
    const columnNames = tableInfo.map((col) => col.name);

    // Handle renaming customer_name to name if it exists
    if (
      columnNames.includes("customer_name") &&
      !columnNames.includes("name")
    ) {
      console.log(
        "[database] Migrating customers table: renaming customer_name to name",
      );
      try {
        await run("ALTER TABLE customers RENAME COLUMN customer_name TO name");
      } catch (err) {
        console.warn(
          "[database] Could not rename customer_name to name:",
          err.message,
        );
        // If rename fails, try the old way (recreate table)
        await run(`
          CREATE TABLE customers_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT,
            dl_number TEXT,
            address TEXT,
            review_note TEXT,
            is_frequent INTEGER DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
          );
        `);
        await run(`
          INSERT INTO customers_new (id, name, phone, dl_number, address, is_frequent, created_at, updated_at)
          SELECT id, customer_name, phone, dl_number, address, is_frequent, created_at, updated_at
          FROM customers;
        `);
        await run("DROP TABLE customers");
        await run("ALTER TABLE customers_new RENAME TO customers");
        console.log("[database] Migrated customers table using copy method");
      }
      // Refresh columnNames after migration
      const updatedTableInfo = await all("PRAGMA table_info(customers)");
      columnNames.length = 0;
      columnNames.push(...updatedTableInfo.map((col) => col.name));
    }

    if (!columnNames.includes("name")) {
      console.log("[database] Migrating customers table: adding name column");
      await run(
        'ALTER TABLE customers ADD COLUMN name TEXT NOT NULL DEFAULT "Unknown"',
      );
    }
    if (!columnNames.includes("phone")) {
      console.log("[database] Migrating customers table: adding phone column");
      await run("ALTER TABLE customers ADD COLUMN phone TEXT");
    }
    if (!columnNames.includes("dl_number")) {
      console.log(
        "[database] Migrating customers table: adding dl_number column",
      );
      await run("ALTER TABLE customers ADD COLUMN dl_number TEXT");
    }
    if (!columnNames.includes("address")) {
      console.log(
        "[database] Migrating customers table: adding address column",
      );
      await run("ALTER TABLE customers ADD COLUMN address TEXT");
    }
    if (!columnNames.includes("review_note")) {
      console.log(
        "[database] Migrating customers table: adding review_note column",
      );
      await run("ALTER TABLE customers ADD COLUMN review_note TEXT");
    }
    if (!columnNames.includes("is_frequent")) {
      console.log(
        "[database] Migrating customers table: adding is_frequent column",
      );
      await run(
        "ALTER TABLE customers ADD COLUMN is_frequent INTEGER DEFAULT 0",
      );
    }
  }

  // Owner account management (single-owner offline app)
  await run(`
    CREATE TABLE IF NOT EXISTS owners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT,
      password_hash TEXT NOT NULL,
      recovery_key_hash TEXT,
      first_name TEXT,
      last_name TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const ownerColumns = await all("PRAGMA table_info(owners)");
  if (!ownerColumns.some((column) => column.name === "recovery_key_hash")) {
    await run("ALTER TABLE owners ADD COLUMN recovery_key_hash TEXT");
  }

  console.log("[database] Database initialized successfully (better-sqlite3)");
  return db;
}

async function getDatabase() {
  if (!db) await initializeDatabase();
  return db;
}

// Product functions
async function addProduct(productData) {
  await getDatabase();

  try {
    // Start transaction
    await exec("BEGIN TRANSACTION");

    const insertSql = `
      INSERT INTO products (
        name, product_type, hsn, generic_name, manufacturer, 
        salt_composition, min_stock_level, unit, description
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const res = await run(insertSql, [
      productData.name,
      productData.product_type,
      productData.hsn || null,
      productData.generic_name || null,
      productData.manufacturer || null,
      productData.salt_composition || null,
      productData.min_stock_level ?? 10,
      productData.unit || "pc",
      productData.description || null,
    ]);

    const productId = res.lastID;
    console.log(`[db] addProduct: Created product ${productId}`);

    const savedBatches = [];
    if (productData.batches && Array.isArray(productData.batches)) {
      for (const batch of productData.batches) {
        try {
          const batchRes = await run(
            `
            INSERT INTO batches (
              product_id, batch_number, mrp, selling_rate, cost_price, 
              quantity, expiry_date, wholesaler_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
            [
              productId,
              batch.batch_number,
              batch.mrp,
              batch.selling_rate,
              batch.cost_price,
              batch.quantity,
              batch.expiry_date || null,
              batch.wholesaler_id || null,
            ],
          );

          savedBatches.push({ id: batchRes.lastID, ...batch });
        } catch (batchErr) {
          console.error(
            `[db] addProduct: Batch insert failed, rolling back:`,
            batchErr.message,
          );
          throw batchErr; // Trigger rollback
        }
      }
    }

    // Fetch the complete product from database
    const product = await get("SELECT * FROM products WHERE id = ?", [
      productId,
    ]);
    if (!product) {
      throw new Error(`Failed to fetch product ${productId} after insert`);
    }

    // Fetch GST rate from HSN
    let gstRate = null;
    if (product.hsn) {
      const hsnData = await get(
        "SELECT gst_rate FROM hsn_codes WHERE hsn_code = ?",
        [product.hsn],
      );
      if (hsnData) {
        gstRate = hsnData.gst_rate;
      }
    }

    // Commit transaction
    await exec("COMMIT");

    console.log(
      `[db] addProduct: SUCCESS - Product ${productId} with ${savedBatches.length} batches`,
    );
    return { ...product, batches: savedBatches, gst_rate: gstRate };
  } catch (err) {
    console.error(`[db] addProduct: ERROR - Rolling back:`, err.message);
    try {
      await exec("ROLLBACK");
    } catch (rollbackErr) {
      console.error(`[db] addProduct: ROLLBACK failed:`, rollbackErr.message);
    }
    throw err;
  }
}

async function getProducts() {
  await getDatabase();
  const products = await all("SELECT * FROM products ORDER BY created_at DESC");
  const getBatchesSql = "SELECT * FROM batches WHERE product_id = ?";
  const getHSNSql = "SELECT gst_rate FROM hsn_codes WHERE hsn_code = ?";

  const result = [];
  for (const p of products) {
    const batches = await all(getBatchesSql, [p.id]);

    // Fetch GST rate from HSN codes if product has HSN
    let gstRate = null;
    if (p.hsn) {
      const hsnData = await get(getHSNSql, [p.hsn]);
      if (hsnData) {
        gstRate = hsnData.gst_rate;
      }
    }

    const resultItem = { ...p, batches, gst_rate: gstRate };
    console.log(
      `[db] getProducts: ${p.name} - HSN: ${p.hsn}, GST Rate: ${gstRate}, Batches: ${batches.length}`,
    );
    result.push(resultItem);
  }
  console.log(`[db] getProducts: Returning ${result.length} products`);
  return result;
}

async function getProductById(id) {
  await getDatabase();
  const product = await get("SELECT * FROM products WHERE id = ?", [id]);
  if (!product) return null;
  const batches = await all("SELECT * FROM batches WHERE product_id = ?", [id]);

  // Fetch GST rate from HSN codes if product has HSN
  let gstRate = null;
  if (product.hsn) {
    const hsnData = await get(
      "SELECT gst_rate FROM hsn_codes WHERE hsn_code = ?",
      [product.hsn],
    );
    if (hsnData) {
      gstRate = hsnData.gst_rate;
    }
  }

  return { ...product, batches, gst_rate: gstRate };
}

async function searchProducts(query) {
  await getDatabase();

  try {
    if (!query || query.trim().length === 0) {
      return [];
    }

    const searchTerm = query.trim().toLowerCase();
    const prefixPattern = `${searchTerm}%`; // Prefix search: "query%"
    const partialPattern = `%${searchTerm}%`; // Partial search: "%query%"

    // Search products by name, generic_name, or salt_composition (case-insensitive)
    // Prioritize prefix matches over partial matches using ORDER BY CASE
    const products = await all(
      `SELECT DISTINCT p.* FROM products p
       WHERE 
         LOWER(p.name) LIKE ? OR 
         LOWER(p.name) LIKE ? OR
         LOWER(p.generic_name) LIKE ? OR 
         LOWER(p.generic_name) LIKE ? OR
         LOWER(p.salt_composition) LIKE ? OR 
         LOWER(p.salt_composition) LIKE ?
       ORDER BY 
         CASE
           WHEN LOWER(p.name) LIKE ? THEN 1
           WHEN LOWER(p.generic_name) LIKE ? THEN 2
           WHEN LOWER(p.salt_composition) LIKE ? THEN 3
           ELSE 4
         END ASC,
         p.name ASC
       LIMIT 50`,
      [
        prefixPattern,
        partialPattern,
        prefixPattern,
        partialPattern,
        prefixPattern,
        partialPattern,
        prefixPattern,
        prefixPattern,
        prefixPattern,
      ],
    );

    console.log(
      `[db] searchProducts: Found ${products.length} products for query "${query}"`,
    );

    // Fetch batches and calculate aggregated data for each product
    const result = [];
    for (const p of products) {
      const batches = await all(
        "SELECT * FROM batches WHERE product_id = ? ORDER BY expiry_date ASC",
        [p.id],
      );

      // Calculate aggregated data from batches
      let total_stock = 0;
      let nearest_expiry = null;
      let cost_price = null;
      let selling_price = null;

      if (batches.length > 0) {
        // Total stock from all batches
        total_stock = batches.reduce((sum, b) => sum + (b.quantity || 0), 0);

        // Nearest expiry date (earliest non-null expiry)
        const validExpiries = batches
          .filter((b) => b.expiry_date)
          .map((b) => b.expiry_date);
        if (validExpiries.length > 0) {
          nearest_expiry = validExpiries[0]; // Already sorted by expiry_date ASC
        }

        // Use cost_price and selling_rate from first batch
        const firstBatch = batches[0];
        cost_price = firstBatch.cost_price;
        selling_price = firstBatch.selling_rate;
      }

      // Fetch GST rate from HSN codes if product has HSN
      let gstRate = null;
      if (p.hsn) {
        const hsnData = await get(
          "SELECT gst_rate FROM hsn_codes WHERE hsn_code = ?",
          [p.hsn],
        );
        if (hsnData) {
          gstRate = hsnData.gst_rate;
        }
      }

      result.push({
        ...p,
        batches,
        gst_rate: gstRate,
        total_stock: total_stock,
        nearest_expiry: nearest_expiry,
        cost_price: cost_price,
        selling_price: selling_price,
      });
    }

    return result;
  } catch (error) {
    console.error("[db] searchProducts error:", error);
    throw error;
  }
}

async function deleteProduct(id) {
  await getDatabase();
  try {
    await exec("BEGIN TRANSACTION");
    // Delete in order of dependencies: invoice_items first (references products), then batches (references products), then products
    await run("DELETE FROM invoice_items WHERE product_id = ?", [id]);
    await run("DELETE FROM batches WHERE product_id = ?", [id]);
    await run("DELETE FROM products WHERE id = ?", [id]);
    await exec("COMMIT");
    console.log(`[db] deleteProduct: SUCCESS - Product ${id} deleted`);
  } catch (err) {
    console.error(`[db] deleteProduct: ERROR - Rolling back:`, err.message);
    try {
      await exec("ROLLBACK");
    } catch (rollbackErr) {
      console.error(
        `[db] deleteProduct: ROLLBACK failed:`,
        rollbackErr.message,
      );
    }
    throw err;
  }
}

async function updateProduct(id, productData) {
  await getDatabase();

  try {
    // Verify product exists before updating
    const existingProduct = await get("SELECT id FROM products WHERE id = ?", [
      id,
    ]);
    if (!existingProduct) {
      throw new Error(`Product ${id} not found`);
    }

    // Start transaction
    await exec("BEGIN TRANSACTION");

    // Update product fields
    const fields = [
      "name",
      "product_type",
      "hsn",
      "generic_name",
      "manufacturer",
      "salt_composition",
      "min_stock_level",
      "unit",
      "description",
    ];

    const setClause = fields.map((f) => `${f} = ?`).join(", ");
    const values = fields.map((f) => productData[f] ?? null);

    await run(
      `UPDATE products SET ${setClause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [...values, id],
    );

    // Handle batch updates with transaction safety
    if (productData.batches && Array.isArray(productData.batches)) {
      // Get existing batches for this product
      const existingBatches = await all(
        "SELECT * FROM batches WHERE product_id = ?",
        [id],
      );
      const existingBatchNumbers = new Set(
        existingBatches.map((b) => b.batch_number),
      );
      const newBatchNumbers = new Set(
        productData.batches.map((b) => b.batch_number),
      );

      // Insert or update batches
      for (const batch of productData.batches) {
        const existing = existingBatches.find(
          (b) => b.batch_number === batch.batch_number,
        );

        if (existing) {
          // Update existing batch
          await run(
            `
            UPDATE batches SET 
              mrp = ?, selling_rate = ?, cost_price = ?, 
              quantity = ?, expiry_date = ?, wholesaler_id = ?,
              updated_at = CURRENT_TIMESTAMP
            WHERE product_id = ? AND batch_number = ?
          `,
            [
              batch.mrp,
              batch.selling_rate,
              batch.cost_price,
              batch.quantity,
              batch.expiry_date || null,
              batch.wholesaler_id || null,
              id,
              batch.batch_number,
            ],
          );
        } else {
          // Insert new batch
          await run(
            `
            INSERT INTO batches (
              product_id, batch_number, mrp, selling_rate, cost_price, 
              quantity, expiry_date, wholesaler_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
            [
              id,
              batch.batch_number,
              batch.mrp,
              batch.selling_rate,
              batch.cost_price,
              batch.quantity,
              batch.expiry_date || null,
              batch.wholesaler_id || null,
            ],
          );
        }
      }

      // Delete batches that were removed
      for (const existing of existingBatches) {
        if (!newBatchNumbers.has(existing.batch_number)) {
          await run(
            "DELETE FROM batches WHERE product_id = ? AND batch_number = ?",
            [id, existing.batch_number],
          );
        }
      }
    }

    // Commit transaction
    await exec("COMMIT");

    console.log(`[db] updateProduct: SUCCESS - Product ${id} updated`);
    return getProductById(id);
  } catch (err) {
    console.error(`[db] updateProduct: ERROR - Rolling back:`, err.message);
    try {
      await exec("ROLLBACK");
    } catch (rollbackErr) {
      console.error(
        `[db] updateProduct: ROLLBACK failed:`,
        rollbackErr.message,
      );
    }
    throw err;
  }
}

// Wholesaler functions
async function addWholesaler(wholesalerData) {
  await getDatabase();
  try {
    const res = await run(
      "INSERT INTO wholesalers (name, contactNumber, gstNumber) VALUES (?, ?, ?)",
      [
        wholesalerData.name,
        wholesalerData.contactNumber || null,
        wholesalerData.gstNumber || null,
      ],
    );
    return { id: res.lastID, ...wholesalerData };
  } catch (err) {
    // Rethrow for caller to handle
    throw err;
  }
}

async function getWholesalers() {
  await getDatabase();
  return all("SELECT * FROM wholesalers ORDER BY name ASC");
}

async function getWholesalerById(id) {
  await getDatabase();
  return get("SELECT * FROM wholesalers WHERE id = ?", [id]);
}

async function updateWholesaler(id, wholesalerData) {
  await getDatabase();
  await run(
    "UPDATE wholesalers SET name = ?, contactNumber = ?, gstNumber = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    [
      wholesalerData.name,
      wholesalerData.contactNumber || null,
      wholesalerData.gstNumber || null,
      id,
    ],
  );
  return getWholesalerById(id);
}

async function deleteWholesaler(id) {
  await getDatabase();
  await run("DELETE FROM wholesalers WHERE id = ?", [id]);
}

// Shop Settings functions
async function getSettings() {
  await getDatabase();
  // Always return the first row (single shop config model)
  const row = await get("SELECT * FROM shop_settings LIMIT 1", []);
  if (!row) {
    // Return default empty object if no row exists
    return {
      shop_name: "",
      owner_name: "",
      phone: "",
      address: "",
      gst_number: "",
      dl_number: "",
    };
  }
  return row;
}

async function saveSettings(settingsData) {
  await getDatabase();
  // Check if a row already exists
  const existing = await get("SELECT id FROM shop_settings LIMIT 1", []);

  if (existing) {
    // Update existing row
    await run(
      `
      UPDATE shop_settings 
      SET shop_name = ?, owner_name = ?, phone = ?, address = ?, gst_number = ?, dl_number = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
      [
        settingsData.shop_name || "",
        settingsData.owner_name || "",
        settingsData.phone || "",
        settingsData.address || "",
        settingsData.gst_number || "",
        settingsData.dl_number || "",
        existing.id,
      ],
    );
    return getSettings();
  } else {
    // Insert new row
    const res = await run(
      `
      INSERT INTO shop_settings (shop_name, owner_name, phone, address, gst_number, dl_number)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
      [
        settingsData.shop_name || "",
        settingsData.owner_name || "",
        settingsData.phone || "",
        settingsData.address || "",
        settingsData.gst_number || "",
        settingsData.dl_number || "",
      ],
    );
    return getSettings();
  }
}

// Product Type functions
async function addProductType(typeData) {
  await getDatabase();
  try {
    const res = await run(
      "INSERT INTO product_types (id, label, is_default) VALUES (?, ?, ?)",
      [
        typeData.name || typeData.id,
        typeData.label,
        0, // custom types are never defaults
      ],
    );
    return {
      id: typeData.name || typeData.id,
      label: typeData.label,
      is_default: false,
    };
  } catch (err) {
    throw err;
  }
}

async function getProductTypes() {
  await getDatabase();
  return all(
    "SELECT * FROM product_types ORDER BY is_default DESC, id ASC",
    [],
  );
}

async function deleteProductType(typeId) {
  await getDatabase();
  // Never allow deleting defaults (check in frontend too)
  const type = await get("SELECT * FROM product_types WHERE id = ?", [typeId]);
  if (type && type.is_default) {
    throw new Error("Cannot delete default product types");
  }
  await run("DELETE FROM product_types WHERE id = ?", [typeId]);
}

// HSN Code functions
async function addHSNCode(hsnData) {
  await getDatabase();
  try {
    const res = await run(
      "INSERT INTO hsn_codes (hsn_code, description, gst_rate, is_active) VALUES (?, ?, ?, ?)",
      [
        hsnData.hsn_code,
        hsnData.description || "",
        hsnData.gst_rate,
        hsnData.is_active !== undefined ? (hsnData.is_active ? 1 : 0) : 1,
      ],
    );
    return {
      hsn_code: hsnData.hsn_code,
      description: hsnData.description || "",
      gst_rate: hsnData.gst_rate,
      is_active: true,
    };
  } catch (err) {
    throw err;
  }
}

async function getHSNCodes() {
  await getDatabase();
  const rows = await all("SELECT * FROM hsn_codes ORDER BY hsn_code ASC", []);
  // Convert is_active from 0/1 to boolean
  return rows.map((row) => ({ ...row, is_active: row.is_active === 1 }));
}

async function updateHSNCode(hsnCode, hsnData) {
  await getDatabase();
  const is_active =
    hsnData.is_active !== undefined ? (hsnData.is_active ? 1 : 0) : 1;
  await run(
    "UPDATE hsn_codes SET description = ?, gst_rate = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE hsn_code = ?",
    [hsnData.description || "", hsnData.gst_rate, is_active, hsnCode],
  );
  const updated = await get("SELECT * FROM hsn_codes WHERE hsn_code = ?", [
    hsnCode,
  ]);
  return { ...updated, is_active: updated.is_active === 1 };
}

async function deleteHSNCode(hsnCode) {
  await getDatabase();
  await run("DELETE FROM hsn_codes WHERE hsn_code = ?", [hsnCode]);
}

// Invoice functions
async function createInvoice(invoiceData) {
  await getDatabase();

  try {
    // Calculate total amount
    let totalAmount = 0;
    const itemsWithSubtotals = [];

    // Process items and calculate subtotals + check stock
    for (const item of invoiceData.items) {
      const quantity = parseInt(item.quantity);
      const sellingRate = parseFloat(item.selling_rate);
      const discountPercent = parseFloat(item.discount_percent || 0);
      const gstPercent = parseFloat(item.gst_percent || 0);

      // Calculate item subtotal before discount
      let subtotal = quantity * sellingRate;

      // Get batch to check stock
      const batch = await get(
        "SELECT * FROM batches WHERE product_id = ? AND batch_number = ?",
        [item.product_id, item.batch_number],
      );

      if (!batch) {
        throw new Error(
          `Batch ${item.batch_number} not found for product ${item.product_id}`,
        );
      }

      if (batch.quantity < quantity) {
        throw new Error(
          `Insufficient stock: ${item.batch_number} has only ${batch.quantity} units, requested ${quantity}`,
        );
      }

      itemsWithSubtotals.push({
        ...item,
        subtotal,
        quantity,
        sellingRate,
        discountPercent,
        gstPercent,
      });

      // Accumulate total (before invoice-level discount)
      totalAmount += subtotal;
    }

    // Apply discount percentages
    const invoiceDiscountPercent = parseFloat(
      invoiceData.discount_percent || 0,
    );
    // Calculate item-level discounts
    let itemDiscountAmount = 0;
    itemsWithSubtotals.forEach((item) => {
      itemDiscountAmount += (item.subtotal * item.discountPercent) / 100;
    });
    // Calculate invoice-level discount
    const invoiceLevelDiscountAmount =
      (totalAmount * invoiceDiscountPercent) / 100;
    const totalDiscountAmount = itemDiscountAmount + invoiceLevelDiscountAmount;
    const taxableAmount = totalAmount - totalDiscountAmount;

    // Calculate GST
    let totalGST = 0;
    itemsWithSubtotals.forEach((item) => {
      const itemTaxable = (item.subtotal * (100 - item.discountPercent)) / 100;
      totalGST += (itemTaxable * item.gstPercent) / 100;
    });

    const finalTotal = taxableAmount + totalGST;

    // Insert invoice
    const amountPaid =
      invoiceData.amount_paid === undefined ||
      invoiceData.amount_paid === null ||
      invoiceData.amount_paid === ""
        ? finalTotal
        : Number(invoiceData.amount_paid);
    if (!Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > finalTotal) {
      throw new Error("Amount paid must be between 0 and the invoice total");
    }
    const amountDue = Math.max(finalTotal - amountPaid, 0);

    const invoiceRes = await run(
      `INSERT INTO invoices (
        customer_name, customer_phone, customer_dl_number, customer_address, 
        notes, discount_percent, total_amount, amount_paid, amount_due
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        invoiceData.customer_name,
        invoiceData.customer_phone || "",
        invoiceData.customer_dl_number || "",
        invoiceData.customer_address || "",
        invoiceData.notes || "",
        invoiceDiscountPercent,
        finalTotal,
        amountPaid,
        amountDue,
      ],
    );

    const invoiceId = invoiceRes.lastID;

    // Insert items and deduct stock from batches
    const savedItems = [];
    for (const item of itemsWithSubtotals) {
      // Get product name to store with item
      const product = await get("SELECT name FROM products WHERE id = ?", [
        item.product_id,
      ]);
      const productName = product ? String(product.name).trim() : ""; // Ensure it's a non-empty string, never "0"

      // Use expiry_date from form if provided, otherwise fetch from batch
      let expiryDate = item.expiry_date || null;
      if (!expiryDate) {
        const batch = await get(
          "SELECT expiry_date FROM batches WHERE product_id = ? AND batch_number = ?",
          [item.product_id, item.batch_number],
        );
        expiryDate = batch ? batch.expiry_date : null;
      }

      console.log(
        `[db] createInvoice: Adding item - Product: "${productName}", HSN: "${item.hsn_code}", Expiry: "${expiryDate}"`,
      );

      const itemRes = await run(
        `INSERT INTO invoice_items (
          invoice_id, product_id, product_name, batch_number, quantity,
          original_selling_rate, selling_rate, mrp, hsn_code,
          discount_percent, gst_percent, is_return, return_reason, subtotal, expiry_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          item.product_id,
          productName,
          item.batch_number,
          item.quantity,
          item.original_selling_rate || item.sellingRate,
          item.sellingRate,
          item.mrp || null,
          item.hsn_code || null,
          item.discountPercent,
          item.gstPercent,
          item.is_return ? 1 : 0,
          item.return_reason || "",
          item.subtotal,
          expiryDate || null,
        ],
      );

      // Deduct stock from batch
      await run(
        "UPDATE batches SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE product_id = ? AND batch_number = ?",
        [item.quantity, item.product_id, item.batch_number],
      );

      savedItems.push({
        id: itemRes.lastID,
        ...item,
      });
    }

    // Return complete invoice object
    return getInvoiceById(invoiceId);
  } catch (err) {
    throw err;
  }
}

async function getInvoices() {
  await getDatabase();
  const invoices = await all(
    "SELECT * FROM invoices ORDER BY created_at DESC",
    [],
  );

  const result = [];
  for (const inv of invoices) {
    const items = await all(
      `SELECT ii.*, COALESCE(ii.product_name, p.name) as product_name 
       FROM invoice_items ii 
       LEFT JOIN products p ON ii.product_id = p.id 
       WHERE ii.invoice_id = ? AND ii.product_id > 0 AND ii.quantity > 0`,
      [inv.id],
    );
    result.push({ ...inv, items });
  }
  return result;
}

async function getInvoiceById(id) {
  await getDatabase();
  const invoice = await get("SELECT * FROM invoices WHERE id = ?", [id]);
  if (!invoice) return null;

  const items = await all(
    `SELECT ii.*, COALESCE(ii.product_name, p.name) as product_name 
     FROM invoice_items ii 
     LEFT JOIN products p ON ii.product_id = p.id 
     WHERE ii.invoice_id = ? AND ii.product_id > 0 AND ii.quantity > 0`,
    [id],
  );

  return { ...invoice, items };
}

function restoreInvoiceItemStock(item, preferredBatchNumber = null) {
  let batchNumber = item.batch_number;
  const originalBatch = get(
    "SELECT batch_number FROM batches WHERE product_id = ? AND batch_number = ?",
    [item.product_id, item.batch_number],
  );

  if (!originalBatch) {
    const preferredBatch = preferredBatchNumber
      ? get(
          "SELECT batch_number FROM batches WHERE product_id = ? AND batch_number = ?",
          [item.product_id, preferredBatchNumber],
        )
      : null;
    const replacementBatch =
      preferredBatch ||
      get(
        "SELECT batch_number FROM batches WHERE product_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
        [item.product_id],
      );

    if (!replacementBatch) {
      throw new Error(
        `Could not restore stock for deleted batch ${item.batch_number}: no replacement batch exists for product ${item.product_id}`,
      );
    }

    batchNumber = replacementBatch.batch_number;
    console.warn(
      `[db] Restoring ${item.quantity} units from deleted batch ${item.batch_number} to replacement batch ${batchNumber} for product ${item.product_id}`,
    );
  }

  const restored = run(
    "UPDATE batches SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE product_id = ? AND batch_number = ?",
    [item.quantity, item.product_id, batchNumber],
  );
  if (restored.changes !== 1) {
    throw new Error(`Could not restore stock for batch ${batchNumber}`);
  }
}

async function deleteInvoice(id) {
  await getDatabase();

  db.transaction(() => {
    const invoice = get("SELECT id FROM invoices WHERE id = ?", [id]);
    if (!invoice) {
      throw new Error(`Invoice ${id} not found`);
    }

    const items = all(
      "SELECT product_id, batch_number, quantity FROM invoice_items WHERE invoice_id = ? AND product_id > 0 AND quantity > 0",
      [id],
    );
    for (const item of items) {
      restoreInvoiceItemStock(item);
    }

    run("DELETE FROM invoice_items WHERE invoice_id = ?", [id]);
    run("DELETE FROM invoices WHERE id = ?", [id]);
  })();
}

async function updateInvoice(id, invoiceData) {
  await getDatabase();

  if (!Array.isArray(invoiceData.items)) {
    await run(
      `UPDATE invoices SET
        customer_name = ?, customer_phone = ?, customer_dl_number = ?,
        customer_address = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [
        invoiceData.customer_name || "",
        invoiceData.customer_phone || "",
        invoiceData.customer_dl_number || "",
        invoiceData.customer_address || "",
        invoiceData.notes || "",
        id,
      ],
    );
    return getInvoiceById(id);
  }

  db.transaction(() => {
    const invoice = get(
      "SELECT id, amount_paid FROM invoices WHERE id = ?",
      [id],
    );
    if (!invoice) {
      throw new Error(`Invoice ${id} not found`);
    }

    if (invoiceData.items.length === 0) {
      throw new Error("An invoice must contain at least one item");
    }

    const oldItems = all(
      "SELECT product_id, batch_number, quantity FROM invoice_items WHERE invoice_id = ?",
      [id],
    );
    for (const item of oldItems) {
      const replacementItem = invoiceData.items.find(
        (updatedItem) =>
          Number(updatedItem.product_id) === Number(item.product_id),
      );
      restoreInvoiceItemStock(item, replacementItem?.batch_number);
    }

    const invoiceDiscountPercent = Number(invoiceData.discount_percent || 0);
    if (!Number.isFinite(invoiceDiscountPercent) || invoiceDiscountPercent < 0 || invoiceDiscountPercent > 100) {
      throw new Error("Invoice discount must be between 0 and 100");
    }

    const processedItems = invoiceData.items.map((item, index) => {
      const productId = Number(item.product_id);
      const quantity = Number(item.quantity);
      const sellingRate = Number(item.selling_rate);
      const discountPercent = Number(item.discount_percent || 0);
      const gstPercent = Number(item.gst_percent || 0);

      if (!Number.isInteger(productId) || productId <= 0 || !item.batch_number) {
        throw new Error(`Item ${index + 1} is missing a valid product or batch`);
      }
      if (!Number.isInteger(quantity) || quantity <= 0) {
        throw new Error(`Item ${index + 1} quantity must be a positive whole number`);
      }
      if (!Number.isFinite(sellingRate) || sellingRate <= 0) {
        throw new Error(`Item ${index + 1} selling rate must be greater than 0`);
      }
      if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
        throw new Error(`Item ${index + 1} discount must be between 0 and 100`);
      }
      if (!Number.isFinite(gstPercent) || gstPercent < 0) {
        throw new Error(`Item ${index + 1} GST rate is invalid`);
      }

      const batch = get(
        "SELECT quantity FROM batches WHERE product_id = ? AND batch_number = ?",
        [productId, item.batch_number],
      );
      if (!batch) {
        throw new Error(`Batch ${item.batch_number} not found for product ${productId}`);
      }
      if (batch.quantity < quantity) {
        throw new Error(
          `Insufficient stock: ${item.batch_number} has only ${batch.quantity} units, requested ${quantity}`,
        );
      }

      return {
        ...item,
        product_id: productId,
        quantity,
        sellingRate,
        discountPercent,
        gstPercent,
        subtotal: quantity * sellingRate,
      };
    });

    const subtotal = processedItems.reduce((sum, item) => sum + item.subtotal, 0);
    const itemDiscount = processedItems.reduce(
      (sum, item) => sum + (item.subtotal * item.discountPercent) / 100,
      0,
    );
    const invoiceDiscount = (subtotal * invoiceDiscountPercent) / 100;
    const taxableAmount = subtotal - itemDiscount - invoiceDiscount;
    const totalGST = processedItems.reduce((sum, item) => {
      const taxable = item.subtotal * (100 - item.discountPercent) / 100;
      return sum + (taxable * item.gstPercent) / 100;
    }, 0);
    const totalAmount = taxableAmount + totalGST;
    const amountPaid =
      invoiceData.amount_paid === undefined || invoiceData.amount_paid === null
        ? Number(invoice.amount_paid || 0)
        : invoiceData.amount_paid === ""
          ? totalAmount
          : Number(invoiceData.amount_paid);
    if (!Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > totalAmount) {
      throw new Error("Amount paid must be between 0 and the invoice total");
    }
    const amountDue = Math.max(totalAmount - amountPaid, 0);

    run(
      `UPDATE invoices SET
        customer_name = ?, customer_phone = ?, customer_dl_number = ?,
        customer_address = ?, notes = ?, discount_percent = ?, total_amount = ?,
        amount_paid = ?, amount_due = ?,
        updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [
        invoiceData.customer_name || "",
        invoiceData.customer_phone || "",
        invoiceData.customer_dl_number || "",
        invoiceData.customer_address || "",
        invoiceData.notes || "",
        invoiceDiscountPercent,
        totalAmount,
        amountPaid,
        amountDue,
        id,
      ],
    );
    run("DELETE FROM invoice_items WHERE invoice_id = ?", [id]);

    for (const item of processedItems) {
      const product = get("SELECT name FROM products WHERE id = ?", [item.product_id]);
      if (!product) {
        throw new Error(`Product ${item.product_id} not found`);
      }

      let expiryDate = item.expiry_date || null;
      if (!expiryDate) {
        const batch = get(
          "SELECT expiry_date FROM batches WHERE product_id = ? AND batch_number = ?",
          [item.product_id, item.batch_number],
        );
        expiryDate = batch?.expiry_date || null;
      }

      run(
        `INSERT INTO invoice_items (
          invoice_id, product_id, product_name, batch_number, quantity,
          original_selling_rate, selling_rate, mrp, hsn_code,
          discount_percent, gst_percent, is_return, return_reason, subtotal, expiry_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          item.product_id,
          String(product.name).trim(),
          item.batch_number,
          item.quantity,
          item.original_selling_rate || item.sellingRate,
          item.sellingRate,
          item.mrp || null,
          item.hsn_code || null,
          item.discountPercent,
          item.gstPercent,
          item.is_return ? 1 : 0,
          item.return_reason || "",
          item.subtotal,
          expiryDate,
        ],
      );

      const deducted = run(
        "UPDATE batches SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE product_id = ? AND batch_number = ? AND quantity >= ?",
        [item.quantity, item.product_id, item.batch_number, item.quantity],
      );
      if (deducted.changes !== 1) {
        throw new Error(`Insufficient stock for batch ${item.batch_number}`);
      }
    }
  })();

  return getInvoiceById(id);
}

async function updateInvoicePayment(id, amountPaid) {
  await getDatabase();

  const invoice = await get("SELECT total_amount FROM invoices WHERE id = ?", [id]);
  if (!invoice) {
    throw new Error(`Invoice ${id} not found`);
  }

  const paid = Number(amountPaid);
  const total = Number(invoice.total_amount);
  if (!Number.isFinite(paid) || paid < 0 || paid > total) {
    throw new Error("Amount paid must be between 0 and the invoice total");
  }

  await run(
    `UPDATE invoices
     SET amount_paid = ?, amount_due = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [paid, Math.max(total - paid, 0), id],
  );
  return getInvoiceById(id);
}

// ========== DASHBOARD AGGREGATION FUNCTIONS ==========

async function getDashboardSummary() {
  await getDatabase();
  try {
    // Total products count
    const productsCount = await get("SELECT COUNT(*) as count FROM products");
    const totalProducts = productsCount?.count || 0;

    // Recent invoices count
    const invoicesCount = await get("SELECT COUNT(*) as count FROM invoices");
    const recentInvoices = invoicesCount?.count || 0;

    return {
      success: true,
      data: {
        totalProducts: totalProducts,
        recentInvoices: recentInvoices,
      },
    };
  } catch (error) {
    console.error("[db] getDashboardSummary error:", error);
    throw error;
  }
}

async function getLowStockItems() {
  await getDatabase();
  try {
    // Query products with low stock
    const query = `
      SELECT 
        p.id as product_id,
        p.name as product_name,
        p.product_type,
        p.min_stock_level,
        COALESCE(SUM(b.quantity), 0) as current_stock
      FROM products p
      LEFT JOIN batches b ON p.id = b.product_id
      GROUP BY p.id, p.name, p.product_type, p.min_stock_level
      HAVING current_stock <= p.min_stock_level
      ORDER BY (p.min_stock_level - current_stock) DESC
    `;

    const lowStockProducts = await all(query);

    // Build response with severity levels
    const items = lowStockProducts.map((item) => {
      const unitsBelow = item.min_stock_level - item.current_stock;
      const severity =
        unitsBelow > item.min_stock_level * 0.5 ? "critical" : "warning";

      return {
        product_id: item.product_id,
        product_name: item.product_name,
        product_type: item.product_type,
        current_stock: item.current_stock,
        min_stock_level: item.min_stock_level,
        units_below: unitsBelow,
        severity: severity,
      };
    });

    return {
      success: true,
      data: {
        count: items.length,
        low_stock_items: items,
      },
    };
  } catch (error) {
    console.error("[db] getLowStockItems error:", error);
    throw error;
  }
}

async function getExpiryOverview(months = 1) {
  await getDatabase();
  try {
    // Calculate date range (today to today + N months)
    const today = new Date();
    const expiryDate = new Date(
      today.getFullYear(),
      today.getMonth() + months,
      today.getDate(),
    );
    const fromDate = today.toISOString().split("T")[0];
    const toDate = expiryDate.toISOString().split("T")[0];

    const query = `
      SELECT 
        b.id,
        b.batch_number,
        b.quantity,
        b.expiry_date,
        p.name as product_name,
        p.product_type
      FROM batches b
      JOIN products p ON b.product_id = p.id
      WHERE b.expiry_date IS NOT NULL 
        AND b.expiry_date >= ? 
        AND b.expiry_date <= ?
        AND b.quantity > 0
      ORDER BY b.expiry_date ASC
    `;

    const batches = await all(query, [fromDate, toDate]);

    return {
      success: true,
      data: {
        batches: batches || [],
      },
    };
  } catch (error) {
    console.error("[db] getExpiryOverview error:", error);
    throw error;
  }
}

async function getSalesOverview(period = "month") {
  await getDatabase();
  try {
    let query = "";
    let params = [];

    if (period === "year") {
      const currentYear = new Date().getFullYear();
      query = `
        SELECT 
          COALESCE(SUM(total_amount), 0) as total_sales,
          COALESCE(SUM(COALESCE(amount_paid, 0)), 0) as total_paid,
          COALESCE(
            SUM(MAX(total_amount - COALESCE(amount_paid, 0), 0)),
            0
          ) as total_due,
          COUNT(*) as bill_count
        FROM invoices
        WHERE strftime('%Y', created_at) = ?
      `;
      params = [currentYear.toString()];
    } else {
      // Default to month
      const today = new Date();
      const currentYear = today.getFullYear();
      const currentMonth = String(today.getMonth() + 1).padStart(2, "0");
      query = `
        SELECT 
          COALESCE(SUM(total_amount), 0) as total_sales,
          COALESCE(SUM(COALESCE(amount_paid, 0)), 0) as total_paid,
          COALESCE(
            SUM(MAX(total_amount - COALESCE(amount_paid, 0), 0)),
            0
          ) as total_due,
          COUNT(*) as bill_count
        FROM invoices
        WHERE strftime('%Y-%m', created_at) = ?
      `;
      params = [`${currentYear}-${currentMonth}`];
    }

    const result = await get(query, params);

    return {
      success: true,
      data: {
        total_sales: result?.total_sales || 0,
        total_paid: result?.total_paid || 0,
        total_due: result?.total_due || 0,
        bill_count: result?.bill_count || 0,
      },
    };
  } catch (error) {
    console.error("[db] getSalesOverview error:", error);
    throw error;
  }
}

async function getPurchaseOverview(period = "month") {
  await getDatabase();
  try {
    let query = "";
    let params = [];

    if (period === "year") {
      const currentYear = new Date().getFullYear();
      query = `
        SELECT 
          COALESCE(SUM(total_amount), 0) as total_purchases,
          COALESCE(SUM(amount_paid), 0) as total_paid,
          COALESCE(SUM(COALESCE(amount_due, total_amount - amount_paid)), 0) as total_due,
          COUNT(*) as bill_count
        FROM purchase_bills
        WHERE strftime('%Y', COALESCE(purchase_date, created_at)) = ?
      `;
      params = [currentYear.toString()];
    } else {
      // Default to month
      const today = new Date();
      const currentYear = today.getFullYear();
      const currentMonth = String(today.getMonth() + 1).padStart(2, "0");
      query = `
        SELECT 
          COALESCE(SUM(total_amount), 0) as total_purchases,
          COALESCE(SUM(amount_paid), 0) as total_paid,
          COALESCE(SUM(COALESCE(amount_due, total_amount - amount_paid)), 0) as total_due,
          COUNT(*) as bill_count
        FROM purchase_bills
        WHERE strftime('%Y-%m', COALESCE(purchase_date, created_at)) = ?
      `;
      params = [`${currentYear}-${currentMonth}`];
    }

    const result = await get(query, params);

    return {
      success: true,
      data: {
        total_purchases: result?.total_purchases || 0,
        total_paid: result?.total_paid || 0,
        total_due: result?.total_due || 0,
        bill_count: result?.bill_count || 0,
      },
    };
  } catch (error) {
    console.error("[db] getPurchaseOverview error:", error);
    throw error;
  }
}

// ========== PURCHASE BILL CRUD FUNCTIONS ==========

async function createPurchaseBill(billData) {
  await getDatabase();

  try {
    // Parse and validate numeric values
    const total_amount = parseFloat(billData.total_amount) || 0;
    const amount_paid = parseFloat(billData.amount_paid) || 0;
    const amount_due = total_amount - amount_paid;

    // Handle wholesaler: look up by name or create if doesn't exist
    let wholesaler_id = billData.wholesaler_id;

    if (!wholesaler_id && billData.wholesaler_name) {
      // Try to find existing wholesaler by name
      const existing = await get("SELECT id FROM wholesalers WHERE name = ?", [
        billData.wholesaler_name,
      ]);

      if (existing) {
        wholesaler_id = existing.id;
      } else {
        // Create new wholesaler if it doesn't exist
        const result = await run(
          "INSERT INTO wholesalers (name, contactNumber, created_at, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
          [billData.wholesaler_name, billData.contact_number || null],
        );
        wholesaler_id = result.lastID;
      }
    }

    if (!wholesaler_id) {
      throw new Error("Wholesaler ID or name is required");
    }

    // Insert purchase bill
    const result = await run(
      `INSERT INTO purchase_bills (
        bill_number, purchase_date, wholesaler_id, total_amount, 
        amount_paid, amount_due, payment_status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [
        billData.bill_number || null,
        billData.purchase_date || null,
        wholesaler_id,
        total_amount,
        amount_paid,
        amount_due,
        amount_paid >= total_amount
          ? "paid"
          : amount_paid > 0
            ? "partial"
            : "unpaid",
        billData.notes || null,
      ],
    );

    // Fetch the created bill with wholesaler info
    const bill = await get(
      `SELECT 
        pb.id, pb.bill_number, pb.purchase_date, pb.total_amount, 
        pb.amount_paid, pb.amount_due, pb.payment_status, pb.notes,
        w.name as wholesaler_name, w.contactNumber as wholesaler_contact
      FROM purchase_bills pb
      LEFT JOIN wholesalers w ON pb.wholesaler_id = w.id
      WHERE pb.id = ?`,
      [result.lastID],
    );

    // Ensure all numeric fields are properly converted
    return {
      id: bill.id,
      bill_number: bill.bill_number || "",
      purchase_date: bill.purchase_date || "",
      wholesaler_name: bill.wholesaler_name || "",
      wholesaler_contact: bill.wholesaler_contact || "",
      total_amount: parseFloat(bill.total_amount) || 0,
      amount_paid: parseFloat(bill.amount_paid) || 0,
      amount_due:
        bill.amount_due !== null && bill.amount_due !== undefined
          ? parseFloat(bill.amount_due) || 0
          : Math.max(
              (parseFloat(bill.total_amount) || 0) -
                (parseFloat(bill.amount_paid) || 0),
              0,
            ),
      payment_status: bill.payment_status || "unpaid",
      notes: bill.notes || "",
    };
  } catch (error) {
    console.error("[db] createPurchaseBill error:", error);
    throw error;
  }
}

async function createPurchaseBillFromImport(billData) {
  await getDatabase();

  const wholesalerName = String(billData.wholesaler_name || "").trim();
  const billNumber = String(billData.bill_number || "").trim();
  const totalAmount = Number(billData.total_amount);
  const amountPaid = Number(billData.amount_paid || 0);
  const items = billData.items;

  if (!wholesalerName) throw new Error("Wholesaler name is required");
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    throw new Error("Total amount must be greater than zero");
  }
  if (!Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > totalAmount) {
    throw new Error("Amount paid must be between zero and the total amount");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("Add at least one invoice item before saving");
  }

  for (const [index, item] of items.entries()) {
    if (!String(item.batch_number || "").trim()) {
      throw new Error(`Batch number is required for item ${index + 1}`);
    }
    if (!Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0) {
      throw new Error(`A whole-number quantity is required for item ${index + 1}`);
    }
    if (!Number.isFinite(Number(item.mrp)) || Number(item.mrp) <= 0) {
      throw new Error(`A valid MRP is required for item ${index + 1}`);
    }
    if (!Number.isFinite(Number(item.cost_price)) || Number(item.cost_price) < 0) {
      throw new Error(`A valid purchase rate is required for item ${index + 1}`);
    }
    if (
      item.selling_rate !== undefined &&
      item.selling_rate !== null &&
      (!Number.isFinite(Number(item.selling_rate)) || Number(item.selling_rate) < 0)
    ) {
      throw new Error(`A valid selling price is required for item ${index + 1}`);
    }
    if (
      !item.product_id &&
      (!item.create_new ||
        !String(item.new_product_name || item.product_name || "").trim() ||
        !String(item.product_type || "").trim())
    ) {
      throw new Error(
        `Choose an existing product or enter a name and type for item ${index + 1}`,
      );
    }
  }

  try {
    const saveImport = db.transaction(() => {
      let wholesaler = get(
        "SELECT id FROM wholesalers WHERE LOWER(name) = LOWER(?)",
        [wholesalerName],
      );
      if (!wholesaler) {
        const inserted = run(
          "INSERT INTO wholesalers (name, contactNumber, created_at, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
          [wholesalerName, billData.contact_number || null],
        );
        wholesaler = { id: inserted.lastID };
      }

      if (billNumber) {
        const duplicate = get(
          `SELECT id FROM purchase_bills
           WHERE LOWER(COALESCE(bill_number, '')) = LOWER(?)
             AND wholesaler_id = ?`,
          [billNumber, wholesaler.id],
        );
        if (duplicate) {
          throw new Error(
            `Invoice ${billNumber} is already recorded for ${wholesalerName}`,
          );
        }
      }

      const amountDue = Math.max(totalAmount - amountPaid, 0);
      const billInsert = run(
        `INSERT INTO purchase_bills (
          bill_number, purchase_date, wholesaler_id, total_amount,
          amount_paid, amount_due, payment_status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [
          billNumber || null,
          billData.purchase_date || null,
          wholesaler.id,
          totalAmount,
          amountPaid,
          amountDue,
          amountDue <= 0 ? "paid" : amountPaid > 0 ? "partial" : "unpaid",
          billData.notes || "Imported from supplier invoice after review",
        ],
      );

      const savedItems = [];
      for (const item of items) {
        let productId = Number(item.product_id) || null;
        if (productId) {
          if (!get("SELECT id FROM products WHERE id = ?", [productId])) {
            throw new Error(`Selected product for "${item.product_name}" no longer exists`);
          }
        } else {
          const productName = String(
            item.new_product_name || item.product_name || "",
          ).trim();
          const productInsert = run(
            `INSERT INTO products (
              name, product_type, hsn, generic_name, manufacturer,
              min_stock_level, unit,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 10, 'pc', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [
              productName,
              String(item.product_type).trim(),
              item.hsn || null,
              item.generic_name || null,
              item.manufacturer || null,
            ],
          );
          productId = productInsert.lastID;
        }

        const product = get("SELECT name FROM products WHERE id = ?", [productId]);
        const batchNumber = String(item.batch_number).trim();
        const quantity = Number(item.quantity);
        const mrp = Number(item.mrp);
        const costPrice = Number(item.cost_price);
        const sellingRate =
          item.selling_rate === undefined || item.selling_rate === null
            ? mrp
            : Number(item.selling_rate);
        const expiryDate = item.expiry_date || null;
        const existingBatch = get(
          `SELECT id, mrp, selling_rate, cost_price, expiry_date
           FROM batches WHERE product_id = ? AND batch_number = ?`,
          [productId, batchNumber],
        );

        if (existingBatch) {
          const pricesMatch =
            Math.abs(Number(existingBatch.mrp) - mrp) < 0.005 &&
            Math.abs(Number(existingBatch.selling_rate) - sellingRate) < 0.005 &&
            Math.abs(Number(existingBatch.cost_price) - costPrice) < 0.005;
          if (!pricesMatch || (existingBatch.expiry_date || null) !== expiryDate) {
            throw new Error(
              `Batch ${batchNumber} for "${product.name}" already exists with different price or expiry details`,
            );
          }
          run(
            `UPDATE batches
             SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [quantity, existingBatch.id],
          );
        } else {
          run(
            `INSERT INTO batches (
              product_id, batch_number, mrp, selling_rate, cost_price,
              quantity, expiry_date, wholesaler_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              productId,
              batchNumber,
              mrp,
              sellingRate,
              costPrice,
              quantity,
              expiryDate,
              wholesaler.id,
            ],
          );
        }

        run(
          `INSERT INTO purchase_bill_items (
            purchase_bill_id, product_id, product_name, hsn, batch_number,
            quantity, mrp, cost_price, selling_rate, scheme_percent,
            scheme_amount, taxable_amount, gst_percent, net_amount, expiry_date
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            billInsert.lastID,
            productId,
            product.name,
            item.hsn || null,
            batchNumber,
            quantity,
            mrp,
            costPrice,
            sellingRate,
            item.scheme_percent ?? null,
            item.scheme_amount ?? null,
            item.taxable_amount ?? null,
            item.gst_percent ?? null,
            item.net_amount ?? null,
            expiryDate,
          ],
        );
        savedItems.push({
          product_id: productId,
          product_name: product.name,
          batch_number: batchNumber,
          quantity,
        });
      }

      const bill = get(
        `SELECT pb.id, pb.bill_number, pb.purchase_date, pb.total_amount,
                pb.amount_paid, pb.amount_due, pb.payment_status, pb.notes,
                w.name AS wholesaler_name, w.contactNumber AS wholesaler_contact
         FROM purchase_bills pb
         LEFT JOIN wholesalers w ON w.id = pb.wholesaler_id
         WHERE pb.id = ?`,
        [billInsert.lastID],
      );
      return {
        ...bill,
        items: savedItems,
      };
    });

    return saveImport();
  } catch (error) {
    console.error("[db] createPurchaseBillFromImport error:", error);
    throw error;
  }
}

async function getPurchaseBills() {
  await getDatabase();

  try {
    const bills = await all(
      `SELECT 
        pb.id, pb.bill_number, pb.purchase_date, pb.total_amount, 
        pb.amount_paid, pb.amount_due, pb.payment_status, pb.notes,
        w.name as wholesaler_name, w.contactNumber as wholesaler_contact
      FROM purchase_bills pb
      LEFT JOIN wholesalers w ON pb.wholesaler_id = w.id
      ORDER BY pb.created_at DESC`,
    );

    // Ensure all numeric fields are properly converted
    return (bills || []).map((bill) => ({
      id: bill.id,
      bill_number: bill.bill_number || "",
      purchase_date: bill.purchase_date || "",
      wholesaler_name: bill.wholesaler_name || "",
      wholesaler_contact: bill.wholesaler_contact || "",
      total_amount: parseFloat(bill.total_amount) || 0,
      amount_paid: parseFloat(bill.amount_paid) || 0,
      amount_due:
        bill.amount_due !== null && bill.amount_due !== undefined
          ? parseFloat(bill.amount_due) || 0
          : Math.max(
              (parseFloat(bill.total_amount) || 0) -
                (parseFloat(bill.amount_paid) || 0),
              0,
            ),
      payment_status: bill.payment_status || "unpaid",
      notes: bill.notes || "",
    }));
  } catch (error) {
    console.error("[db] getPurchaseBills error:", error);
    throw error;
  }
}

async function updatePurchaseBill(id, billData) {
  await getDatabase();

  try {
    // Verify bill exists
    const existingBill = await get(
      "SELECT id FROM purchase_bills WHERE id = ?",
      [id],
    );
    if (!existingBill) {
      throw new Error(`Purchase bill ${id} not found`);
    }

    // Parse numeric values
    const amount_paid = parseFloat(billData.amount_paid);

    // Fetch current total_amount to calculate amount_due
    const current = await get(
      "SELECT total_amount FROM purchase_bills WHERE id = ?",
      [id],
    );
    const total_amount = parseFloat(current.total_amount) || 0;
    const amount_due = total_amount - amount_paid;
    const payment_status =
      amount_paid >= total_amount
        ? "paid"
        : amount_paid > 0
          ? "partial"
          : "unpaid";

    // Update purchase bill
    await run(
      `UPDATE purchase_bills SET 
        amount_paid = ?, amount_due = ?, payment_status = ?,
        notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [amount_paid, amount_due, payment_status, billData.notes || null, id],
    );

    // Fetch and return updated bill with wholesaler info
    const bill = await get(
      `SELECT 
        pb.id, pb.bill_number, pb.purchase_date, pb.total_amount, 
        pb.amount_paid, pb.amount_due, pb.payment_status, pb.notes,
        w.name as wholesaler_name, w.contactNumber as wholesaler_contact
      FROM purchase_bills pb
      LEFT JOIN wholesalers w ON pb.wholesaler_id = w.id
      WHERE pb.id = ?`,
      [id],
    );

    // Ensure all numeric fields are properly converted
    return {
      id: bill.id,
      bill_number: bill.bill_number || "",
      purchase_date: bill.purchase_date || "",
      wholesaler_name: bill.wholesaler_name || "",
      wholesaler_contact: bill.wholesaler_contact || "",
      total_amount: parseFloat(bill.total_amount) || 0,
      amount_paid: parseFloat(bill.amount_paid) || 0,
      amount_due: parseFloat(bill.amount_due) || 0,
      payment_status: bill.payment_status || "unpaid",
      notes: bill.notes || "",
    };
  } catch (error) {
    console.error("[db] updatePurchaseBill error:", error);
    throw error;
  }
}

async function deletePurchaseBill(id) {
  await getDatabase();

  try {
    const deleteBill = db.transaction(() => {
      const bill = get("SELECT id FROM purchase_bills WHERE id = ?", [id]);
      if (!bill) throw new Error(`Purchase bill ${id} not found`);

      const importedItems = all(
        `SELECT product_id, batch_number, quantity
         FROM purchase_bill_items WHERE purchase_bill_id = ?`,
        [id],
      );
      for (const item of importedItems) {
        const batch = get(
          `SELECT id, quantity FROM batches
           WHERE product_id = ? AND batch_number = ?`,
          [item.product_id, item.batch_number],
        );
        if (!batch || Number(batch.quantity) < Number(item.quantity)) {
          throw new Error(
            `Cannot delete this bill because batch ${item.batch_number} no longer has the full imported quantity in stock`,
          );
        }
        run(
          `UPDATE batches
           SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [item.quantity, batch.id],
        );
      }

      run("DELETE FROM purchase_bill_items WHERE purchase_bill_id = ?", [id]);
      run("DELETE FROM purchase_bills WHERE id = ?", [id]);
    });
    deleteBill();

    return { success: true, id };
  } catch (error) {
    console.error("[db] deletePurchaseBill error:", error);
    throw error;
  }
}

async function getRecentInvoices(limit = 10) {
  await getDatabase();
  try {
    const query = `
      SELECT 
        id,
        customer_name,
        customer_phone,
        total_amount,
        created_at,
        updated_at
      FROM invoices
      ORDER BY created_at DESC
      LIMIT ?
    `;

    const invoices = await all(query, [limit]);

    return {
      success: true,
      data: {
        invoices: invoices || [],
      },
    };
  } catch (error) {
    console.error("[db] getRecentInvoices error:", error);
    throw error;
  }
}

// Authentication functions
const crypto = require("crypto");

function hashPassword(password) {
  return crypto.createHash("sha256").update(password).digest("hex");
}

function normalizeRecoveryKey(recoveryKey) {
  return String(recoveryKey || "")
    .replace(/[\s-]/g, "")
    .toUpperCase();
}

function hashRecoveryKey(recoveryKey) {
  return crypto
    .createHash("sha256")
    .update(normalizeRecoveryKey(recoveryKey))
    .digest("hex");
}

async function rotateOwnerRecoveryKey(currentPassword) {
  await getDatabase();

  if (typeof currentPassword !== "string" || currentPassword.length === 0) {
    throw new Error("Current password is required");
  }

  const owner = await get(
    "SELECT id, password_hash FROM owners WHERE is_active = 1 LIMIT 1",
  );
  if (!owner || owner.password_hash !== hashPassword(currentPassword || "")) {
    throw new Error("Current password is incorrect");
  }

  const recoveryKey = crypto.randomBytes(24).toString("hex").toUpperCase();
  await run(
    `UPDATE owners SET recovery_key_hash = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND is_active = 1`,
    [hashRecoveryKey(recoveryKey), owner.id],
  );
  return recoveryKey;
}

async function resetOwnerPasswordWithRecoveryKey(recoveryKey, newPassword) {
  await getDatabase();

  if (typeof newPassword !== "string" || newPassword.length < 8) {
    throw new Error("Password must be at least 8 characters");
  }

  const normalizedKey = normalizeRecoveryKey(recoveryKey);
  if (!/^[A-F0-9]{48}$/.test(normalizedKey)) {
    throw new Error("Invalid recovery key");
  }

  const owner = await get(
    "SELECT id, recovery_key_hash FROM owners WHERE is_active = 1 LIMIT 1",
  );
  if (!owner?.recovery_key_hash) {
    throw new Error("No recovery key has been set up on this computer");
  }

  const storedHash = Buffer.from(owner.recovery_key_hash, "hex");
  const suppliedHash = Buffer.from(hashRecoveryKey(normalizedKey), "hex");
  if (
    storedHash.length !== suppliedHash.length ||
    !crypto.timingSafeEqual(storedHash, suppliedHash)
  ) {
    throw new Error("Invalid recovery key");
  }

  await run(
    `UPDATE owners SET password_hash = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND is_active = 1`,
    [hashPassword(newPassword), owner.id],
  );
  return { success: true };
}

async function ownerExists() {
  await getDatabase();
  try {
    const owner = await get(
      "SELECT id FROM owners WHERE is_active = 1 LIMIT 1",
    );
    return !!owner;
  } catch (error) {
    console.error("[db] ownerExists error:", error);
    return false;
  }
}

async function verifyOwnerByUsername(username) {
  await getDatabase();
  try {
    const owner = await get(
      "SELECT id, username, email, first_name, last_name FROM owners WHERE (username = ? OR email = ?) AND is_active = 1",
      [username.toLowerCase(), username.toLowerCase()],
    );
    if (!owner) {
      return null;
    }
    return {
      id: owner.id,
      username: owner.username,
      email: owner.email,
      first_name: owner.first_name,
      last_name: owner.last_name,
    };
  } catch (error) {
    console.error("[db] verifyOwnerByUsername error:", error);
    return null;
  }
}

async function getOwner() {
  await getDatabase();
  try {
    const owner = await get("SELECT * FROM owners WHERE is_active = 1 LIMIT 1");
    return owner || null;
  } catch (error) {
    console.error("[db] getOwner error:", error);
    return null;
  }
}

async function registerOwner(
  username,
  email,
  password,
  firstName = "",
  lastName = "",
) {
  await getDatabase();
  try {
    // Check if owner already exists
    const existing = await get(
      "SELECT id FROM owners WHERE is_active = 1 LIMIT 1",
    );
    if (existing) {
      throw new Error("Owner account already exists");
    }

    const passwordHash = hashPassword(password);

    const result = await run(
      `INSERT INTO owners (username, email, password_hash, first_name, last_name, is_active) 
       VALUES (?, ?, ?, ?, ?, 1)`,
      [
        username.toLowerCase(),
        email.toLowerCase(),
        passwordHash,
        firstName,
        lastName,
      ],
    );

    console.log("[db] Owner registered successfully");

    return {
      id: result.lastID,
      username: username.toLowerCase(),
      email: email.toLowerCase(),
      first_name: firstName,
      last_name: lastName,
    };
  } catch (error) {
    console.error("[db] registerOwner error:", error);
    throw error;
  }
}

async function loginOwner(username, password) {
  await getDatabase();
  try {
    const passwordHash = hashPassword(password);

    const owner = await get(
      `SELECT * FROM owners WHERE (username = ? OR email = ?) AND is_active = 1 AND password_hash = ?`,
      [username.toLowerCase(), username.toLowerCase(), passwordHash],
    );

    if (!owner) {
      throw new Error("Invalid credentials");
    }

    console.log("[db] Owner login successful:", owner.username);

    return {
      id: owner.id,
      username: owner.username,
      email: owner.email,
      first_name: owner.first_name,
      last_name: owner.last_name,
    };
  } catch (error) {
    console.error("[db] loginOwner error:", error);
    throw error;
  }
}

// Customer functions
async function saveCustomer(customerData) {
  await getDatabase();
  try {
    const { name, phone, dl_number, address, review_note } = customerData;

    if (!name || name.trim() === "") {
      throw new Error("Customer name is required");
    }

    // Normalize phone to handle empty strings
    const normalizedPhone = phone ? phone.trim() : "";

    console.log("[db] saveCustomer: Saving customer", {
      name,
      phone: normalizedPhone,
      dl_number,
      address,
      review_note,
    });

    // Check if customer already exists (only if phone is provided and not empty)
    let existingCustomer = null;
    if (normalizedPhone) {
      existingCustomer = await get(
        "SELECT id FROM customers WHERE LOWER(customer_name) = LOWER(?) AND phone = ?",
        [name.trim(), normalizedPhone],
      );
    } else {
      existingCustomer = await get(
        "SELECT id FROM customers WHERE LOWER(customer_name) = LOWER(?) AND (phone IS NULL OR phone = '')",
        [name.trim()],
      );
    }

    if (existingCustomer) {
      // Update existing customer
      const updateResult = await run(
        `UPDATE customers
         SET dl_number = ?, address = ?,
             review_note = CASE WHEN ? IS NULL THEN review_note ELSE ? END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          dl_number || "",
          address || "",
          review_note ?? null,
          review_note ?? null,
          existingCustomer.id,
        ],
      );
      console.log(
        "[db] saveCustomer: Updated customer",
        existingCustomer.id,
        "changes:",
        updateResult.changes,
      );
      return existingCustomer.id;
    } else {
      // Create new customer
      const result = await run(
        "INSERT INTO customers (customer_name, phone, dl_number, address, review_note) VALUES (?, ?, ?, ?, ?)",
        [name.trim(), normalizedPhone, dl_number || "", address || "", review_note || ""],
      );
      console.log("[db] saveCustomer: Created new customer", result.lastID);
      return result.lastID;
    }
  } catch (error) {
    console.error("[db] saveCustomer error:", error);
    throw error;
  }
}

async function getCustomers() {
  await getDatabase();
  try {
    const customers = await all(
      "SELECT * FROM customers ORDER BY customer_name ASC",
    );
    console.log("[db] getCustomers: Retrieved", customers.length, "customers");
    return customers;
  } catch (error) {
    console.error("[db] getCustomers error:", error);
    throw error;
  }
}

async function getCustomerById(id) {
  await getDatabase();
  try {
    const customer = await get("SELECT * FROM customers WHERE id = ?", [id]);
    console.log("[db] getCustomerById:", customer ? "Found" : "Not found", id);
    return customer;
  } catch (error) {
    console.error("[db] getCustomerById error:", error);
    throw error;
  }
}

async function deleteCustomer(id) {
  await getDatabase();
  try {
    await run("DELETE FROM customers WHERE id = ?", [id]);
    console.log("[db] deleteCustomer: Deleted customer", id);
  } catch (error) {
    console.error("[db] deleteCustomer error:", error);
    throw error;
  }
}

async function searchCustomers(searchQuery) {
  await getDatabase();
  try {
    const query = `
      SELECT * FROM customers 
      WHERE LOWER(customer_name) LIKE LOWER(?) 
      OR LOWER(phone) LIKE LOWER(?)
      ORDER BY customer_name ASC
      LIMIT 20
    `;
    const searchPattern = `%${searchQuery}%`;
    const customers = await all(query, [searchPattern, searchPattern]);
    console.log(
      "[db] searchCustomers:",
      customers.length,
      "results for",
      searchQuery,
    );
    return customers;
  } catch (error) {
    console.error("[db] searchCustomers error:", error);
    throw error;
  }
}

module.exports = {
  initializeDatabase,
  getDatabase,
  addProduct,
  getProducts,
  getProductById,
  searchProducts,
  deleteProduct,
  updateProduct,
  addWholesaler,
  getWholesalers,
  getWholesalerById,
  updateWholesaler,
  deleteWholesaler,
  getSettings,
  saveSettings,
  addProductType,
  getProductTypes,
  deleteProductType,
  addHSNCode,
  getHSNCodes,
  updateHSNCode,
  deleteHSNCode,
  createInvoice,
  getInvoices,
  getInvoiceById,
  deleteInvoice,
  updateInvoice,
  updateInvoicePayment,
  getDashboardSummary,
  getLowStockItems,
  getExpiryOverview,
  getSalesOverview,
  getPurchaseOverview,
  getRecentInvoices,
  createPurchaseBill,
  createPurchaseBillFromImport,
  getPurchaseBills,
  updatePurchaseBill,
  deletePurchaseBill,
  ownerExists,
  rotateOwnerRecoveryKey,
  resetOwnerPasswordWithRecoveryKey,
  verifyOwnerByUsername,
  getOwner,
  registerOwner,
  loginOwner,
  saveCustomer,
  getCustomers,
  getCustomerById,
  deleteCustomer,
  searchCustomers,
};
