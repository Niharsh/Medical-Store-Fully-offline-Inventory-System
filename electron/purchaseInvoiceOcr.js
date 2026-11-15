const path = require("path");

const englishModelPath = path.join(
  path.dirname(require.resolve("@tesseract.js-data/eng")),
  "4.0.0_best_int",
);

function parseAmount(value) {
  const parsed = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function parseInvoiceDate(text) {
  const match = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (!match) return "";

  const [, day, month, year] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day)
  ) {
    return "";
  }
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function parseInvoiceItems(lines) {
  const items = [];
  const seenSerials = new Set();

  for (const line of lines) {
    const text = String(line.text || "").trim();
    const serialMatch = text.match(/^(\d{1,2})\s*[|.)]?\s*(.+)$/);
    if (!serialMatch) continue;

    const serial = Number(serialMatch[1]);
    if (serial < 1 || serial > 100 || seenSerials.has(serial)) continue;

    const body = serialMatch[2];
    const hsnMatch = body.match(/(?:^|\D)(\d{4,10})(?=\D|$)/);
    if (!hsnMatch || !/[a-z]/i.test(body.slice(0, hsnMatch.index))) continue;

    const hsn = hsnMatch[1];
    if (hsn.length < 6 && !body.includes("|")) continue;
    const hsnPosition = body.indexOf(hsn, hsnMatch.index);
    let productName = body
      .slice(0, hsnPosition)
      .replace(/^[\s|:;.-]+|[\s|:;.-]+$/g, "")
      .replace(/^[|:;.-]+/, "")
      .trim();
    if (body.includes("|")) productName = productName.replace(/\s+1$/, "");
    if (!productName) continue;

    const valuesText = body.slice(hsnPosition + hsn.length);
    const numericValues = (
      valuesText.match(
        /(?<![\d.])\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g,
      ) || []
    ).map(parseAmount);

    items.push({
      serial,
      product_name: productName,
      hsn: hsn.length >= 6 ? hsn : "",
      mrp: numericValues[0] ?? null,
      quantity:
        numericValues[1] !== null &&
        Number.isInteger(numericValues[1]) &&
        numericValues[1] > 0
          ? numericValues[1]
          : null,
      cost_price: numericValues[2] ?? null,
      scheme_percent: null,
      scheme_amount: null,
      taxable_amount: null,
      gst_percent: null,
      net_amount: null,
      confidence: Number.isFinite(line.confidence) ? line.confidence : null,
    });
    seenSerials.add(serial);
  }

  return items.sort((left, right) => left.serial - right.serial);
}

function parseInvoiceText(lines) {
  const text = lines.map((line) => line.text || "").join("\n");
  const upperText = text.toUpperCase();
  const numberCandidates = text.match(/\b[A-Z0-9]{10,}\b/gi) || [];
  const billNumber =
    numberCandidates.find((candidate) => /[A-Z]/i.test(candidate) && /\d/.test(candidate)) || "";
  const supplierMatch = text.match(/\bPOPULAR\s+AGENCIES\b/i);
  const phoneMatch = text.match(/\bM\s*:\s*(\d{8,12})/i);
  const payableLine = lines.find((line) => /net\s*payable/i.test(line.text || ""));
  const payableMatch = payableLine?.text.match(/[\d,]+\.\d{1,2}/);
  const items = parseInvoiceItems(lines);

  return {
    supplier_name: supplierMatch ? "Popular Agencies" : "",
    bill_number: billNumber,
    purchase_date: parseInvoiceDate(text),
    contact_number: phoneMatch ? phoneMatch[1] : "",
    total_amount: payableMatch ? parseAmount(payableMatch[0]) : null,
    amount_paid: 0,
    items,
    raw_text: text,
    matched_invoice_format: upperText.includes("POPULAR AGENCIES"),
  };
}

async function recognizePurchaseInvoice(imageVariants) {
  if (!Array.isArray(imageVariants) || imageVariants.length === 0) {
    throw new Error("Please upload a clear bill image");
  }

  const { createWorker } = require("tesseract.js");
  const worker = await createWorker("eng", 1, {
    langPath: englishModelPath,
    gzip: true,
    cacheMethod: "none",
    logger: () => {},
  });

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: "6",
      preserve_interword_spaces: "1",
    });

    let bestResult = null;
    for (const variant of imageVariants) {
      if (!variant?.bytes || !Number.isInteger(variant.rotation)) {
        throw new Error("Invalid invoice image data");
      }

      const { data } = await worker.recognize(
        Buffer.from(variant.bytes),
        {},
        { text: true, blocks: true },
      );
      const lines = (data.blocks || []).flatMap((block) =>
        (block.paragraphs || []).flatMap((paragraph) =>
          (paragraph.lines || []).map((line) => ({
            text: String(line.text || "").replace(/\s+/g, " ").trim(),
            confidence: line.confidence,
          })),
        ),
      );
      const parsed = parseInvoiceText(lines);
      const averageConfidence =
        lines.length > 0
          ? lines.reduce((total, line) => total + (line.confidence || 0), 0) /
            lines.length
          : 0;
      const score = parsed.items.length * 100 + averageConfidence;

      if (!bestResult || score > bestResult.score) {
        bestResult = {
          ...parsed,
          rotation: variant.rotation,
          ocr_confidence: Math.round(averageConfidence),
          score,
        };
      }
    }

    if (!bestResult) throw new Error("Could not read the uploaded bill");
    delete bestResult.score;
    return bestResult;
  } finally {
    await worker.terminate();
  }
}

module.exports = { parseInvoiceItems, parseInvoiceText, recognizePurchaseInvoice };
