# 🏥 Medical Store Inventory & Billing Management System

> A desktop-first, offline-capable medical store billing and inventory system designed for single-shop operators. Reliable in low- or no-network environments and packaged for desktop via Electron.

---

## ❓ Why this project exists

Small medical shops need a simple, dependable system that works even when internet connectivity is unreliable. This project provides a compact, offline-first billing and inventory workflow tailored to shop owners who need:

- Fast billing and invoice generation
- Batch-based inventory and expiry management

---

## ✨ Key features

### Inventory Management

- **Add / edit / remove products** with flexible product types
- **Batch tracking** with quantities and per-batch expiry dates
- **Search & filter** by name, type, or batch
- **Low stock indicators** to highlight replenishment needs

### Expiry Management

- **3-month and 1-month pre-expiry alerts** per batch
- **Expiry dashboard** to review soon-to-expire stock
- **Actions** to view or remove expired batches

### Billing System

- **Create invoices** with multiple line items
- **Quantity shown before product name** (prints clearly on thermal/A4 receipts)
- **Paid / pending amount handling** with clear invoice state
- **₹NaN handling** guarded so invoices display correctly even when amounts are zero
- **Print-friendly layouts** for thermal and A4 printing modes

### Customer Management

- **Customer directory** with contact details, addresses, and invoice counts
- **Invoice history** with links to view each customer's invoices
- **Customer profiles** for billing/shipping addresses, GSTINs, states, discounts, and notes
- **WhatsApp and phone-call actions**; customer name, phone, license, and address edits update linked invoices
- **Customer profile deletion** hides the profile while retaining its invoice history

### Purchase Management

- **Record supplier purchases** (supplier name, bill number, date, contact)
- **Automatic stock updates** when purchase entries are created
- **Purchase history** with search and filtering
- **Offline purchase invoice import** for bill photos, with editable OCR review
  and explicit confirmation before purchase and stock records are saved. Batch
  number and expiry must be entered manually when they are not printed.

### Shop Profile Management

- **Shop details** (name, address, contact) used across invoices and reports

---

## 🛠 Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, Tailwind CSS, React Router |
| Backend | Electron Main Process (Node.js) |
| Database | SQLite (local file) |
| Packaging | Electron (desktop builds) |
| Testing | Playwright (acceptance test) |

---

## 📁 Project structure

```
medical-store-inventory-system/
├── frontend/           # React source code (Vite + Tailwind)
├── electron/           # Electron main process & IPC handlers
├── database/           # SQLite helpers & initialization
├── public/             # Static assets
└── README.md           # This file
```

---

## 🚀 Getting started

### Prerequisites

- Node.js 18 or newer (<https://nodejs.org/>)
- Git (recommended) - <https://git-scm.com/>


### Development workflow

1. **Clone the repository**

   ```bash
   git clone https://github.com/Niharsh/Medical-Store-Fully-offline-Inventory-System.git
   cd medical-store-inventory-system
   ```

2. **Install dependencies**

   ```bash
   cd frontend
   npm install
   cd ..
   ```

3. **Run in development mode**

   ```bash
   npm run dev
   ```

   This command starts the Vite dev server (default `http://localhost:5173`) and launches
   the Electron desktop application. Changes to frontend or backend code reload automatically.

4. **Build for distribution**

   ```bash
   npm run dist
   ```

   On Windows, this creates an installer and a portable executable under
   `dist-electron/`.

### Build Windows executables on GitHub

The **Build Windows executables** workflow can build both files on a GitHub-hosted
Windows runner. Run it manually from the repository's **Actions** tab to download
the executables as a workflow artifact. To publish downloadable release assets,
push a version tag such as `v1.0.0`; the workflow creates a GitHub release with
the installer and portable executable attached.

The executables are unsigned. Windows may show a security warning when they are
downloaded or launched; building on GitHub does not remove that warning. Trusted
code-signing requires a code-signing certificate.

---

## 🛠 Features overview

- **Offline-first billing & inventory** tailored for single medical shops
- Batch-based quantity tracking with expiry alerts
- Invoice creation, printing (thermal/A4) with tax calculations
- Customer directory with invoice history and WhatsApp contact
- Purchase entry form with automatic stock updates
- Shop settings management

The application runs entirely locally using SQLite; no network or cloud services are
required once installed.

## 💾 Local data storage

On Windows, the database and app data are stored outside the installation folder at
`%APPDATA%\Choudhary Medical Store`. App updates therefore do not replace inventory
or invoice data. On first launch after this storage change, an existing database in
the previous app-data folder is migrated automatically when the new database does
not already exist.

Printed invoice PDFs are saved under
`%APPDATA%\Choudhary Medical Store\Downloaded Invoices`; automatic database backups
are kept in the `backups` subfolder.

### Offline password recovery

While signed in, open **Settings & Management → Password Recovery Key** and
create a key using your current password. Save the displayed key somewhere
secure; it is shown only once. Creating a replacement invalidates the previous
key. If you forget the password, use **Forgot Password** on the login screen and
enter the saved key. The key hash is stored locally with the owner account; no
online service or shared developer password is used. Password recovery is not
available until a key has been created.

---

## 🧩 Technical stack

| Layer     | Technology              |
|-----------|-------------------------|
| Frontend  | React 18, Vite, Tailwind CSS |
| Backend   | Electron main process (Node.js) |
| Database  | SQLite (local file)     |
| Packaging | Electron                |

---

## 💡 Troubleshooting

- **Port 5173 occupied** – dev script automatically switches to the next available port.
- **Electron shows blank window** – ensure the Vite server is running (`npm run dev`).
- **SQLite locked** – close all instances of the app before restarting.

---

## 📄 License

This project is released under the MIT License.

---

## 🙋‍♂️ Author

Niharsh
