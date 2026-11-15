import React, { useEffect, useMemo, useState } from 'react';
import { FileUp, LoaderCircle, RotateCw, ScanLine } from 'lucide-react';
import { useProducts } from '../../context/ProductContext';
import { usePurchaseBills } from '../../context/PurchaseBillsContext';

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const PRODUCT_TYPE_FALLBACKS = [
  { value: 'tablet', label: 'Tablet' },
  { value: 'syrup', label: 'Syrup' },
  { value: 'powder', label: 'Powder' },
  { value: 'cream', label: 'Cream' },
  { value: 'diaper', label: 'Diaper' },
  { value: 'condom', label: 'Condom' },
  { value: 'sachet', label: 'Sachet' },
];

const toInputValue = (value) => (
  value === null || value === undefined ? '' : String(value)
);

const normalizeProductName = (name) => String(name || '')
  .toLowerCase()
  .replace(/[^a-z0-9]/g, '');

const findExactProduct = (name, hsn, products) => products.find((product) => (
  normalizeProductName(product.name) === normalizeProductName(name)
  && (!hsn || !product.hsn || String(product.hsn) === String(hsn))
));

const loadImage = (file) => new Promise((resolve, reject) => {
  const image = new Image();
  const objectUrl = URL.createObjectURL(file);
  image.onload = () => {
    URL.revokeObjectURL(objectUrl);
    resolve(image);
  };
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    reject(new Error('Could not open this image. Try a JPG or PNG file.'));
  };
  image.src = objectUrl;
});

const makeImageVariant = async (file, rotation) => {
  const image = await loadImage(file);
  const isSideways = rotation % 180 !== 0;
  const imageWidth = isSideways ? image.naturalHeight : image.naturalWidth;
  const imageHeight = isSideways ? image.naturalWidth : image.naturalHeight;
  const scale = Math.min(2, 2400 / Math.max(imageWidth, imageHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(imageWidth * scale));
  canvas.height = Math.max(1, Math.round(imageHeight * scale));

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the bill image for reading');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((rotation * Math.PI) / 180);
  context.drawImage(
    image,
    (-image.naturalWidth * scale) / 2,
    (-image.naturalHeight * scale) / 2,
    image.naturalWidth * scale,
    image.naturalHeight * scale,
  );

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Could not prepare the bill image for reading'));
    }, 'image/png');
  });
  return {
    rotation,
    bytes: new Uint8Array(await blob.arrayBuffer()),
  };
};

const PurchaseInvoiceImport = ({ onImportComplete }) => {
  const {
    products,
    productTypes,
    fetchProducts,
    fetchProductTypes,
  } = useProducts();
  const {
    createPurchaseBillFromImport,
    fetchPurchaseBills,
    fetchSummary,
  } = usePurchaseBills();
  const [file, setFile] = useState(null);
  const [fileUrl, setFileUrl] = useState('');
  const [scanRotation, setScanRotation] = useState(0);
  const [previewRotation, setPreviewRotation] = useState(0);
  const [invoice, setInvoice] = useState(null);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isReviewed, setIsReviewed] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    fetchProducts();
    fetchProductTypes();
  }, [fetchProducts, fetchProductTypes]);

  useEffect(() => {
    if (!file) {
      setFileUrl('');
      return undefined;
    }

    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const availableProductTypes = useMemo(() => {
    const contextTypes = productTypes
      .map((type) => ({
        value: type.name || type.id || type.label,
        label: type.label || type.name || type.id,
      }))
      .filter((type) => type.value && type.label);
    const types = contextTypes.length ? contextTypes : PRODUCT_TYPE_FALLBACKS;
    return Array.from(new Map(types.map((type) => [type.value, type])).values());
  }, [productTypes]);

  const updateInvoiceField = (field, value) => {
    setInvoice((current) => ({ ...current, [field]: value }));
    setIsReviewed(false);
  };

  const updateItem = (serial, field, value) => {
    setInvoice((current) => ({
      ...current,
      items: current.items.map((item) => (
        item.serial === serial ? { ...item, [field]: value } : item
      )),
    }));
    setIsReviewed(false);
  };

  const handleFileChange = (event) => {
    const selectedFile = event.target.files?.[0] || null;
    event.target.value = '';
    setError('');
    setSuccess('');
    setInvoice(null);
    setIsReviewed(false);
    setScanRotation(0);
    setPreviewRotation(0);

    if (!selectedFile) {
      setFile(null);
      return;
    }
    if (!selectedFile.type.startsWith('image/')) {
      setFile(null);
      setError('Choose a bill photo or scan in JPG, PNG, or another image format.');
      return;
    }
    if (selectedFile.size > MAX_FILE_SIZE) {
      setFile(null);
      setError('The bill image must be smaller than 20 MB.');
      return;
    }
    setFile(selectedFile);
  };

  const handleRecognize = async (baseRotation = scanRotation) => {
    if (!file) {
      setError('Choose an invoice image first.');
      return;
    }

    setError('');
    setSuccess('');
    setIsReviewed(false);
    setIsRecognizing(true);
    try {
      const rotations = Array.from(new Set([
        baseRotation,
        (baseRotation + 270) % 360,
      ]));
      const imageVariants = await Promise.all(
        rotations.map((rotation) => makeImageVariant(file, rotation)),
      );
      if (!window?.api?.recognizePurchaseInvoice) {
        throw new Error('Offline invoice OCR is unavailable in this app version.');
      }

      const response = await window.api.recognizePurchaseInvoice(imageVariants);
      if (!response?.success) {
        throw new Error(response?.message || 'Could not read the invoice image.');
      }

      const result = response.data;
      const items = (result.items || []).map((item) => {
        const match = findExactProduct(item.product_name, item.hsn, products);
        return {
          ...item,
          product_id: match ? String(match.id) : '',
          new_product_name: item.product_name,
          product_type: '',
          generic_name: '',
          manufacturer: '',
          batch_number: '',
          expiry_date: '',
          selling_rate: toInputValue(item.mrp),
        };
      });

      setInvoice({
        ...result,
        wholesaler_name: result.supplier_name || '',
        total_amount: toInputValue(result.total_amount),
        amount_paid: toInputValue(result.amount_paid ?? 0),
        items,
      });
      setScanRotation(baseRotation);
      setPreviewRotation(result.rotation || baseRotation);
      if (items.length === 0) {
        setError('OCR could not find item rows. Rotate the image or enter the bill manually.');
      }
    } catch (recognitionError) {
      setError(recognitionError.message || 'Could not read the invoice image.');
    } finally {
      setIsRecognizing(false);
    }
  };

  const validateForSave = () => {
    if (!invoice?.wholesaler_name?.trim()) return 'Enter the supplier name.';
    if (!invoice.total_amount || Number(invoice.total_amount) <= 0) {
      return 'Enter the invoice total amount.';
    }
    if (Number(invoice.amount_paid) < 0 || Number(invoice.amount_paid) > Number(invoice.total_amount)) {
      return 'Amount paid must be between zero and the invoice total.';
    }
    if (!invoice.items.length) return 'The invoice has no item rows.';

    for (const item of invoice.items) {
      if (!item.product_id && (
        !item.create_new || !item.new_product_name?.trim() || !item.product_type
      )) {
        return `Choose an inventory product or enter a name and type for row ${item.serial}.`;
      }
      if (!item.batch_number?.trim()) {
        return `Enter the batch number for row ${item.serial}. It is not printed on this invoice.`;
      }
      if (!Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0) {
        return `Enter a whole-number quantity for row ${item.serial}.`;
      }
      if (!Number(item.mrp) || Number(item.mrp) <= 0) {
        return `Enter a valid MRP for row ${item.serial}.`;
      }
      if (item.cost_price === null || item.cost_price === '' || Number(item.cost_price) < 0) {
        return `Enter the purchase rate for row ${item.serial}.`;
      }
      if (item.selling_rate === '' || Number(item.selling_rate) < 0) {
        return `Enter the selling price for row ${item.serial}.`;
      }
    }
    return '';
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    if (!isReviewed) {
      setError('Review the extracted details and confirm the checkbox before saving.');
      return;
    }
    const validationError = validateForSave();
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        wholesaler_name: invoice.wholesaler_name.trim(),
        bill_number: invoice.bill_number.trim(),
        purchase_date: invoice.purchase_date || null,
        contact_number: invoice.contact_number || '',
        total_amount: Number(invoice.total_amount),
        amount_paid: Number(invoice.amount_paid || 0),
        items: invoice.items.map((item) => ({
          product_id: item.product_id ? Number(item.product_id) : null,
          create_new: Boolean(item.create_new),
          product_name: item.product_name.trim(),
          new_product_name: item.new_product_name.trim(),
          product_type: item.product_type,
          generic_name: item.generic_name,
          manufacturer: item.manufacturer,
          hsn: item.hsn || '',
          batch_number: item.batch_number.trim(),
          expiry_date: item.expiry_date || null,
          quantity: Number(item.quantity),
          mrp: Number(item.mrp),
          cost_price: Number(item.cost_price),
          selling_rate: Number(item.selling_rate),
          scheme_percent: item.scheme_percent === '' ? null : item.scheme_percent,
          scheme_amount: item.scheme_amount === '' ? null : item.scheme_amount,
          taxable_amount: item.taxable_amount === '' ? null : item.taxable_amount,
          gst_percent: item.gst_percent === '' ? null : item.gst_percent,
          net_amount: item.net_amount === '' ? null : item.net_amount,
        })),
      };

      await createPurchaseBillFromImport(payload);
      await Promise.all([
        fetchProducts(),
        fetchPurchaseBills(),
        fetchSummary(),
      ]);
      setFile(null);
      setInvoice(null);
      setSuccess('Purchase bill saved and inventory stock added.');
      if (onImportComplete) await onImportComplete();
    } catch (saveError) {
      setError(saveError.message || 'Could not save this purchase bill.');
    } finally {
      setIsSaving(false);
    }
  };

  const productTypeOptions = (currentType) => {
    const options = availableProductTypes.some((type) => type.value === currentType)
      ? availableProductTypes
      : [...availableProductTypes, { value: currentType, label: currentType }];
    return options;
  };

  return (
    <section className="bg-white p-6 rounded-lg shadow">
      <div className="flex items-start gap-3 mb-4">
        <div className="rounded-lg bg-blue-50 p-2 text-blue-700">
          <ScanLine size={22} />
        </div>
        <div>
          <h3 className="text-lg font-semibold">Import Purchase Invoice</h3>
          <p className="text-sm text-gray-600">
            Upload a photo or scan. OCR runs locally on this computer; nothing is
            saved until you review and confirm the details.
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="mb-4 rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          {success}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700">
          <FileUp size={18} />
          Choose bill image
          <input
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>
        {file && <span className="text-sm text-gray-700">{file.name}</span>}
        {file && (
          <button
            type="button"
            onClick={() => handleRecognize()}
            disabled={isRecognizing || isSaving}
            className="inline-flex items-center justify-center gap-2 rounded border border-blue-600 px-4 py-2 font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
          >
            {isRecognizing ? <LoaderCircle className="animate-spin" size={18} /> : <ScanLine size={18} />}
            {isRecognizing ? 'Reading invoice locally...' : 'Read invoice'}
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-gray-500">
        Image formats are supported for now. Keep the original bill; OCR can
        misread faded or rotated text.
      </p>

      {file && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="flex h-48 w-48 items-center justify-center overflow-hidden rounded border bg-gray-50">
            <img
              src={fileUrl}
              alt="Uploaded purchase invoice preview"
              className="max-h-full max-w-full object-contain"
              style={{ transform: `rotate(${previewRotation}deg)` }}
            />
          </div>
          <button
            type="button"
            disabled={isRecognizing || isSaving}
            onClick={() => handleRecognize((scanRotation + 90) % 360)}
            className="inline-flex items-center gap-2 rounded border px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <RotateCw size={16} />
            Rotate 90° and rescan
          </button>
        </div>
      )}

      {invoice && (
        <form onSubmit={handleSave} className="mt-6 space-y-5">
          <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Check every value before saving. Batch number and expiry are not
            present in the shared invoice layout, so enter batch numbers manually.
            Blank OCR values must be filled in for stock to be added.
            <span className="ml-1 font-semibold">
              OCR confidence: {invoice.ocr_confidence}%.
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <label className="text-sm font-medium text-gray-700">
              Supplier *
              <input
                value={invoice.wholesaler_name}
                onChange={(event) => updateInvoiceField('wholesaler_name', event.target.value)}
                className="mt-1 w-full rounded border px-3 py-2"
                required
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Invoice number
              <input
                value={invoice.bill_number}
                onChange={(event) => updateInvoiceField('bill_number', event.target.value)}
                className="mt-1 w-full rounded border px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Purchase date
              <input
                type="date"
                value={invoice.purchase_date}
                onChange={(event) => updateInvoiceField('purchase_date', event.target.value)}
                className="mt-1 w-full rounded border px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Supplier phone
              <input
                value={invoice.contact_number}
                onChange={(event) => updateInvoiceField('contact_number', event.target.value)}
                className="mt-1 w-full rounded border px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Invoice total *
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={invoice.total_amount}
                onChange={(event) => updateInvoiceField('total_amount', event.target.value)}
                className="mt-1 w-full rounded border px-3 py-2"
                required
              />
            </label>
            <label className="text-sm font-medium text-gray-700">
              Amount paid
              <input
                type="number"
                min="0"
                step="0.01"
                value={invoice.amount_paid}
                onChange={(event) => updateInvoiceField('amount_paid', event.target.value)}
                className="mt-1 w-full rounded border px-3 py-2"
              />
            </label>
          </div>

          <div>
            <h4 className="mb-3 font-semibold">Invoice items ({invoice.items.length})</h4>
            <div className="space-y-4">
              {invoice.items.map((item) => (
                <article key={item.serial} className="rounded-lg border border-gray-200 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h5 className="font-semibold">Row {item.serial}</h5>
                    <span className={`rounded px-2 py-1 text-xs ${
                      item.confidence !== null && item.confidence < 70
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-gray-100 text-gray-700'
                    }`}>
                      OCR {item.confidence ?? 0}%
                    </span>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="text-sm font-medium text-gray-700">
                      Inventory product *
                      <select
                        value={item.product_id || (item.create_new ? 'new' : '')}
                        onChange={(event) => {
                          const value = event.target.value;
                          updateItem(item.serial, 'product_id', value === 'new' ? '' : value);
                          updateItem(item.serial, 'create_new', value === 'new');
                        }}
                        className="mt-1 w-full rounded border px-3 py-2"
                        required
                      >
                        <option value="">Select an existing product or choose new</option>
                        {products.map((product) => (
                          <option key={product.id} value={String(product.id)}>
                            {product.name}
                          </option>
                        ))}
                        <option value="new">Create a new product manually</option>
                      </select>
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      Product name *
                      <input
                        value={item.new_product_name}
                        onChange={(event) => {
                          updateItem(item.serial, 'new_product_name', event.target.value);
                          updateItem(item.serial, 'product_name', event.target.value);
                        }}
                        className="mt-1 w-full rounded border px-3 py-2"
                        required
                      />
                    </label>
                    {item.create_new && (
                      <label className="text-sm font-medium text-gray-700">
                        Product type *
                        <select
                          value={item.product_type}
                          onChange={(event) => updateItem(item.serial, 'product_type', event.target.value)}
                          className="mt-1 w-full rounded border px-3 py-2"
                          required
                        >
                          <option value="">Select product type</option>
                          {productTypeOptions(item.product_type).map((type) => (
                            <option key={type.value} value={type.value}>{type.label}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {item.create_new && (
                      <>
                        <label className="text-sm font-medium text-gray-700">
                          Generic name (optional)
                          <input
                            value={item.generic_name}
                            onChange={(event) => updateItem(item.serial, 'generic_name', event.target.value)}
                            className="mt-1 w-full rounded border px-3 py-2"
                          />
                        </label>
                        <label className="text-sm font-medium text-gray-700">
                          Manufacturer (optional)
                          <input
                            value={item.manufacturer}
                            onChange={(event) => updateItem(item.serial, 'manufacturer', event.target.value)}
                            className="mt-1 w-full rounded border px-3 py-2"
                          />
                        </label>
                      </>
                    )}
                    <label className="text-sm font-medium text-gray-700">
                      HSN
                      <input
                        value={item.hsn}
                        onChange={(event) => updateItem(item.serial, 'hsn', event.target.value)}
                        className="mt-1 w-full rounded border px-3 py-2"
                      />
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      Batch number *
                      <input
                        value={item.batch_number}
                        onChange={(event) => updateItem(item.serial, 'batch_number', event.target.value)}
                        className="mt-1 w-full rounded border px-3 py-2"
                        required
                      />
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      Expiry date
                      <input
                        type="date"
                        value={item.expiry_date}
                        onChange={(event) => updateItem(item.serial, 'expiry_date', event.target.value)}
                        className="mt-1 w-full rounded border px-3 py-2"
                      />
                    </label>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    {[
                      ['quantity', 'Quantity *', '1'],
                      ['mrp', 'MRP *', '0.01'],
                      ['cost_price', 'Purchase rate *', '0'],
                      ['selling_rate', 'Selling price *', '0'],
                      ['scheme_percent', 'Scheme %', '0'],
                      ['scheme_amount', 'Scheme amount', '0'],
                      ['taxable_amount', 'Taxable amount', '0'],
                      ['gst_percent', 'GST %', '0'],
                      ['net_amount', 'Line net amount', '0'],
                    ].map(([field, label, min]) => (
                      <label key={field} className="text-xs font-medium text-gray-600">
                        {label}
                        <input
                          type="number"
                          min={min}
                          step={field === 'quantity' ? '1' : '0.01'}
                          value={toInputValue(item[field])}
                          onChange={(event) => updateItem(item.serial, field, event.target.value)}
                          className="mt-1 w-full rounded border px-2 py-2 text-sm"
                          required={['quantity', 'mrp', 'cost_price', 'selling_rate'].includes(field)}
                        />
                      </label>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </div>

          <details className="rounded border p-3">
            <summary className="cursor-pointer text-sm font-medium">Show raw OCR text</summary>
            <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap text-xs text-gray-600">
              {invoice.raw_text}
            </pre>
          </details>

          <label className="flex items-start gap-2 rounded bg-gray-50 p-3 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={isReviewed}
              onChange={(event) => setIsReviewed(event.target.checked)}
              className="mt-1"
            />
            <span>
              I checked the supplier, bill details, products, quantities, batch
              numbers, prices, and any OCR values. Save this bill and add its
              quantities to inventory.
            </span>
          </label>

          <button
            type="submit"
            disabled={isSaving || isRecognizing || !isReviewed}
            className="w-full rounded bg-green-700 px-4 py-3 font-semibold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? 'Saving bill and stock...' : 'Confirm and add to purchases and inventory'}
          </button>
        </form>
      )}
    </section>
  );
};

export default PurchaseInvoiceImport;
