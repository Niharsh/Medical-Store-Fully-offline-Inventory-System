import React, { useEffect, useState } from 'react';
import { useInvoices } from '../../context/InvoiceContext';
import { useProducts } from '../../context/ProductContext';
import ErrorAlert from '../Common/ErrorAlert';


const BillingForm = ({ onBillingComplete, editingInvoice, onCancelEdit }) => {
  const { createInvoice, updateInvoice, error: invoiceError } = useInvoices();
  const { products, fetchProducts } = useProducts();
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const [billItems, setBillItems] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [saveCustomer, setSaveCustomer] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [formData, setFormData] = useState({
    customer_name: '',
    customer_phone: '',
    customer_dl_number: '',
    customer_address: '',
    review_note: '',
    discount_percent: '',
    amount_paid: '',
  });

  useEffect(() => {
    if (!editingInvoice) return;

    setFormData({
      customer_name: editingInvoice.customer_name || '',
      customer_phone: editingInvoice.customer_phone || '',
      customer_dl_number: editingInvoice.customer_dl_number || '',
      customer_address: editingInvoice.customer_address || '',
      review_note: '',
      discount_percent: String(editingInvoice.discount_percent ?? ''),
      amount_paid: String(editingInvoice.amount_paid ?? editingInvoice.total_amount ?? ''),
    });
    setBillItems((editingInvoice.items || []).map(item => ({
      product_id: String(item.product_id || ''),
      batch_number: item.batch_number || '',
      quantity: String(item.quantity || ''),
      original_selling_rate: String(item.original_selling_rate ?? item.selling_rate ?? ''),
      selling_rate: String(item.selling_rate ?? ''),
      mrp: String(item.mrp ?? ''),
      hsn_code: item.hsn_code || '',
      expiry_date: item.expiry_date || '',
      discount_percent: String(item.discount_percent ?? ''),
      gst_percent: String(item.gst_percent ?? ''),
      is_return: item.is_return === 1 || item.is_return === true,
      return_reason: item.return_reason || '',
    })));
  }, [editingInvoice]);

  useEffect(() => {
    console.log('📋 BillingForm useEffect: products.length =', products.length);
    if (products.length === 0) {
      console.log('📋 BillingForm: Calling fetchProducts...');
      fetchProducts();
    } else {
      console.log('📋 BillingForm: Products already loaded:', products.map(p => ({ id: p.id, name: p.name, hsn: p.hsn, gst_rate: p.gst_rate, batches: p.batches?.length || 0 })));
    }
  }, [products, fetchProducts]);

  // Fetch customers on mount
  useEffect(() => {
    const fetchCustomers = async () => {
      try {
        if (!window?.api?.getCustomers) {
          console.log('⚠️ BillingForm: window.api.getCustomers not available');
          return;
        }
        const response = await window.api.getCustomers();
        if (response?.success && response?.data?.customers) {
          setCustomers(response.data.customers);
          console.log('✅ BillingForm: Loaded', response.data.customers.length, 'customers');
        } else {
          console.warn('⚠️ BillingForm: Failed to load customers:', response?.message);
        }
      } catch (err) {
        console.error('❌ BillingForm: Error fetching customers:', err);
      }
    };
    fetchCustomers();
  }, []);


  const handleAddItem = () => {
    setBillItems([...billItems, { 
      product_id: '', 
      batch_number: '',
      quantity: '', 
      original_selling_rate: '', // Store original batch selling rate
      selling_rate: '', // Allow editing
      mrp: '',
      hsn_code: '', // Auto-filled from product
      expiry_date: '', // Auto-filled from batch
      discount_percent: formData.discount_percent || '', // Pre-fill from top-level discount
      gst_percent: '', // Will be auto-filled from product's HSN if available
      is_return: false, // Return flag
      return_reason: '' // Return reason
    }]);
  };

  const handleItemChange = (index, field, value) => {
    const updatedItems = [...billItems];
    updatedItems[index][field] = value;

    // Auto-fill batches, selling rate, HSN code, and GST if product is selected
    if (field === 'product_id' && value) {
      const selectedProduct = products.find(p => p.id === parseInt(value));
      console.log('🔍 BillingForm: Selected product:', selectedProduct?.name, 'HSN:', selectedProduct?.hsn, 'GST Rate:', selectedProduct?.gst_rate, 'Batches:', selectedProduct?.batches?.length);
      
      if (selectedProduct && selectedProduct.batches && selectedProduct.batches.length > 0) {
        // Set first batch as default
        updatedItems[index].batch_number = selectedProduct.batches[0].batch_number;
        updatedItems[index].original_selling_rate = selectedProduct.batches[0].selling_rate;
        updatedItems[index].selling_rate = selectedProduct.batches[0].selling_rate;
        updatedItems[index].mrp = selectedProduct.batches[0].mrp;
        
        // ✅ Auto-fill HSN code from product.hsn and GST from gst_rate (convert to string)
        updatedItems[index].hsn_code = selectedProduct.hsn || '';
        updatedItems[index].gst_percent = String(selectedProduct.gst_rate || '');
        console.log('✅ BillingForm: Auto-filled HSN:', updatedItems[index].hsn_code, 'GST:', updatedItems[index].gst_percent);
      } else {
        console.log('⚠️ BillingForm: No product or batches found, clearing fields');
        updatedItems[index].batch_number = '';
        updatedItems[index].original_selling_rate = '';
        updatedItems[index].selling_rate = '';
        updatedItems[index].mrp = '';
        updatedItems[index].hsn_code = '';
        updatedItems[index].gst_percent = '';
      }
    }

    // Auto-fill selling rate, MRP, and expiry date when batch is selected
    if (field === 'batch_number' && updatedItems[index].product_id) {
      const selectedProduct = products.find(p => p.id === parseInt(updatedItems[index].product_id));
      if (selectedProduct && selectedProduct.batches) {
        const selectedBatch = selectedProduct.batches.find(b => b.batch_number === value);
        if (selectedBatch) {
          updatedItems[index].original_selling_rate = selectedBatch.selling_rate;
          updatedItems[index].selling_rate = selectedBatch.selling_rate;
          updatedItems[index].mrp = selectedBatch.mrp;
          updatedItems[index].expiry_date = selectedBatch.expiry_date || '';
          console.log('✅ BillingForm: Batch selected, expiry_date set to:', updatedItems[index].expiry_date);
        }
      }
    }

    setBillItems(updatedItems);
  };

  const handleRemoveItem = (index) => {
    setBillItems(billItems.filter((_, i) => i !== index));
  };

  const handleSelectCustomer = (customerId) => {
    setSelectedCustomerId(customerId);
    if (customerId) {
      const customer = customers.find(c => c.id === parseInt(customerId));
      if (customer) {
        setFormData({
          ...formData,
          customer_name: customer.customer_name || customer.name || '',
          customer_phone: customer.phone || '',
          customer_dl_number: customer.dl_number || '',
          customer_address: customer.address || '',
          review_note: customer.review_note || '',
        });
        setShowSearchResults(false);
        console.log('✅ BillingForm: Auto-filled customer details from:', customer.customer_name || customer.name);
      }
    }
  };

  const handleCustomerNameChange = (value) => {
    setFormData({
      ...formData,
      customer_name: value,
      review_note: selectedCustomerId ? '' : formData.review_note,
    });
    setSelectedCustomerId('');
    
    // Show search results if query length >= 1
    if (value.length >= 1) {
      const filtered = customers.filter(c => 
        (c.customer_name && c.customer_name.toLowerCase().includes(value.toLowerCase())) ||
        (c.name && c.name.toLowerCase().includes(value.toLowerCase())) ||
        (c.phone && c.phone.includes(value))
      );
      setSearchResults(filtered);
      setShowSearchResults(true);
    } else {
      setShowSearchResults(false);
      setSearchResults([]);
    }
  };

  const handleSelectSearchResult = (customer) => {
    setFormData({
      ...formData,
      customer_name: customer.customer_name || customer.name || '',
      customer_phone: customer.phone || '',
      customer_dl_number: customer.dl_number || '',
      customer_address: customer.address || '',
      review_note: customer.review_note || '',
    });
    setSelectedCustomerId(customer.id);
    setShowSearchResults(false);
    setSearchResults([]);
    console.log('✅ BillingForm: Selected customer from search:', customer.customer_name || customer.name);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setLoading(true);

    try {
      if (!formData.customer_name) {
        throw new Error('Customer name is required');
      }

      if (billItems.length === 0) {
        throw new Error('Add at least one item to the bill');
      }

      // Validate all items have required fields
      for (let i = 0; i < billItems.length; i++) {
        const item = billItems[i];
        if (!item.product_id || !item.batch_number || !item.quantity || !item.selling_rate) {
          throw new Error(`Item ${i + 1} is missing required fields (product, batch, quantity, selling rate)`);
        }
        // Validate selling rate is positive
        if (parseFloat(item.selling_rate) <= 0) {
          throw new Error(`Item ${i + 1}: Selling rate must be greater than 0`);
        }
      }

      // Prepare invoice data with batch and selling rate information
      const invoiceData = {
        customer_name: formData.customer_name,
        customer_phone: formData.customer_phone || "",
        customer_dl_number: formData.customer_dl_number || "",
        customer_address: formData.customer_address || "",
        discount_percent: parseFloat(formData.discount_percent) || 0,
        amount_paid: formData.amount_paid.trim() === ''
          ? ''
          : parseFloat(formData.amount_paid),
        items: billItems.map(item => ({
          product_id: parseInt(item.product_id),
          batch_number: item.batch_number,
          quantity: parseInt(item.quantity),
          original_selling_rate: parseFloat(item.original_selling_rate), // Store original for history
          selling_rate: parseFloat(item.selling_rate), // Final price (may be edited)
          mrp: parseFloat(item.mrp), // For invoice display only
          hsn_code: item.hsn_code || '', // HSN code for invoice display
          expiry_date: item.expiry_date || '', // Expiry date for invoice display
          discount_percent: parseFloat(item.discount_percent) || 0, // Per-item discount
          gst_percent: parseFloat(item.gst_percent) || 0, // Per-item GST
          is_return: item.is_return || false, // Return flag
          return_reason: item.return_reason || '' // Return reason
        })),
      };

      console.log('📤 BillingForm: Customer address value:', formData.customer_address);
      console.log('📤 BillingForm: Sending invoice payload:', JSON.stringify(invoiceData, null, 2));

      const savedInvoice = editingInvoice
        ? await updateInvoice(editingInvoice.id, invoiceData)
        : await createInvoice(invoiceData);
      console.log(
        editingInvoice ? '✅ BillingForm: Invoice updated successfully:' : '✅ BillingForm: Invoice created successfully:',
        savedInvoice,
      );

      // Save customer if checkbox is checked
      const selectedCustomer = customers.find(
        customer => customer.id === parseInt(selectedCustomerId, 10),
      );
      const reviewNoteChanged =
        selectedCustomer &&
        (selectedCustomer.review_note || '') !== formData.review_note;
      if (saveCustomer || reviewNoteChanged) {
        try {
          const customerData = {
            name: formData.customer_name,
            phone: formData.customer_phone || '',
            dl_number: formData.customer_dl_number || '',
            address: formData.customer_address || '',
            review_note: formData.review_note || '',
          };
          console.log('💾 BillingForm: Saving customer data:', customerData);
          const response = await window.api.saveCustomer(customerData);
          if (response?.success) {
            console.log('✅ BillingForm: Customer saved successfully, id:', response?.data?.id);
            // Refresh customer list
            try {
              const customersResponse = await window.api.getCustomers();
              if (customersResponse?.success && customersResponse?.data?.customers) {
                setCustomers(customersResponse.data.customers);
                console.log('✅ BillingForm: Customer list refreshed:', customersResponse.data.customers.length, 'customers');
              } else {
                console.warn('⚠️ BillingForm: Failed to refresh customers:', customersResponse?.message);
              }
            } catch (fetchErr) {
              console.error('❌ BillingForm: Error refreshing customer list:', fetchErr);
            }
          } else {
            console.warn('⚠️ BillingForm: Failed to save customer:', response?.message);
            alert('Could not save customer: ' + (response?.message || 'Unknown error'));
          }
        } catch (err) {
          console.error('❌ BillingForm: Error saving customer:', err);
          alert('Error saving customer: ' + err.message);
          // Don't throw error - invoice was already created successfully
        }
      }

      // Reset form
      setBillItems([]);
      setSaveCustomer(false);
      setSelectedCustomerId('');
      setFormData({
        customer_name: '',
        customer_phone: '',
        customer_dl_number: '',
        customer_address: '',
        review_note: '',
        discount_percent: '',
        amount_paid: '',
      });

      // Refetch products to ensure inventory quantities are current
      // This prevents stale product selections in the form
      console.log('🔄 BillingForm: Refetching products after invoice save');
      await fetchProducts();

      if (onBillingComplete) {
        onBillingComplete(savedInvoice);
      }
    } catch (err) {
      console.error('❌ BillingForm: Error saving invoice:', err);
      console.error('  Response data:', err.response?.data);
      console.error('  Status:', err.response?.status);
      
      // ✅ Enhanced error handling for backend validation errors
      let errorMessage = editingInvoice ? 'Failed to update bill' : 'Failed to create bill';
      
      if (err.response?.data) {
        const data = err.response.data;
        
        // Handle serializer ValidationError (dict format)
        if (typeof data === 'object' && !Array.isArray(data)) {
          // Check for 'items' field errors (array of validation errors)
          if (data.items && Array.isArray(data.items)) {
            // Get the first validation error message
            if (data.items[0]) {
              errorMessage = Array.isArray(data.items[0]) 
                ? data.items[0][0] 
                : data.items[0];
            }
          }
          // Check for 'detail' field (generic error message)
          else if (data.detail) {
            errorMessage = data.detail;
          }
          // Check for other field errors
          else {
            const firstErrorKey = Object.keys(data)[0];
            if (firstErrorKey) {
              const errorValue = data[firstErrorKey];
              errorMessage = Array.isArray(errorValue) ? errorValue[0] : errorValue;
            }
          }
        }
        // Handle list format errors
        else if (Array.isArray(data)) {
          errorMessage = data[0] || errorMessage;
        }
        // Handle string error messages
        else if (typeof data === 'string') {
          errorMessage = data;
        }
      }
      // Fallback to error message or network error
      else if (err.message) {
        errorMessage = err.message;
      }
      
      console.log('🚨 Final error message:', errorMessage);
      setFormError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="card">
      <div className="flex items-center justify-between gap-4">
        <h2 className="section-header-lg">
          {editingInvoice ? `Edit Invoice #${editingInvoice.id}` : 'Create Invoice'}
        </h2>
        {editingInvoice && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="btn-secondary"
            disabled={loading}
          >
            Cancel Edit
          </button>
        )}
      </div>

      {(formError || invoiceError) && (
        <ErrorAlert error={formError || invoiceError} onDismiss={() => setFormError('')} />
      )}

      {/* Customer Details */}
      <h3 className="section-subheader">Customer Information</h3>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="form-group relative">
          <label className="form-label form-label-required">Customer Name</label>
          <input
            type="text"
            value={formData.customer_name}
            onChange={(e) => handleCustomerNameChange(e.target.value)}
            onFocus={() => formData.customer_name.length >= 1 && setShowSearchResults(true)}
            className="input-field"
            placeholder="Enter customer name"
            autoComplete="off"
          />
          
          {/* Search Results Dropdown */}
          {showSearchResults && searchResults.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-300 rounded-lg shadow-lg z-10 max-h-48 overflow-y-auto">
              {searchResults.map(customer => (
                <div
                  key={customer.id}
                  onClick={() => handleSelectSearchResult(customer)}
                  className="px-4 py-2 hover:bg-blue-50 cursor-pointer border-b last:border-b-0"
                >
                  <div className="font-medium text-gray-900">{customer.customer_name || customer.name}</div>
                  <div className="text-sm text-gray-500">
                    {customer.phone ? `📞 ${customer.phone}` : ''} 
                    {customer.dl_number ? ` | DL: ${customer.dl_number}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}

          {showSearchResults && searchResults.length === 0 && formData.customer_name.length >= 1 && (
            <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-300 rounded-lg shadow-lg z-10 p-3 text-center text-gray-500 text-sm">
              No matching customers. Will be saved as new.
            </div>
          )}
        </div>

        <div className="form-group">
          <label className="form-label">Phone Number</label>
          <input
            type="tel"
            value={formData.customer_phone}
            onChange={(e) => setFormData({ ...formData, customer_phone: e.target.value })}
            className="input-field"
            placeholder="Optional"
          />
        </div>

        <div className="form-group">
          <label className="form-label">Drug License No</label>
          <input
            type="text"
            value={formData.customer_dl_number}
            onChange={(e) => setFormData({ ...formData, customer_dl_number: e.target.value })}
            className="input-field"
            placeholder="Optional DL number"
          />
        </div>

        <div className="form-group">
          <label className="form-label">Customer Address</label>
          <textarea
            rows={2}
            value={formData.customer_address}
            onChange={(e) => setFormData({ ...formData, customer_address: e.target.value })}
            className="input-field"
            placeholder="Enter customer address"
          />
        </div>

        <div className="form-group">
          <label className="form-label">Review Note (private reminder)</label>
          <textarea
            rows={2}
            value={formData.review_note}
            onChange={(e) => setFormData({ ...formData, review_note: e.target.value })}
            className="input-field bg-yellow-100"
            placeholder="Private reminder for this customer"
          />
          <p className="text-xs text-gray-500 mt-1">Saved with customer details and not included on the bill.</p>
        </div>

        <div className="form-group">
          <label className="form-label">Discount (%)</label>
          <input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={formData.discount_percent}
            onChange={(e) => setFormData({ ...formData, discount_percent: e.target.value })}
            className="input-field"
            placeholder="Optional discount percentage"
          />
        </div>

        <div className="form-group">
          <label className="flex items-center gap-2 cursor-pointer mt-8">
            <input
              type="checkbox"
              checked={saveCustomer}
              onChange={(e) => setSaveCustomer(e.target.checked)}
              className="w-4 h-4"
            />
            <span className="text-sm font-medium text-gray-700">💾 Save customer details</span>
          </label>
          <p className="text-xs text-gray-500 mt-1">Save this customer to quickly select them in future bills</p>
        </div>
      </div>

      {/* Bill Items */}
      <h3 className="section-subheader divider-section">Bill Items (Products)</h3>
        
      {billItems.length === 0 ? (
        <div className="bg-gray-50 p-6 rounded-lg text-center mb-6">
          <p className="text-gray-500 mb-4">No items added. Click "Add Item" to start building the invoice.</p>
          <button
            type="button"
            onClick={handleAddItem}
            className="btn-primary"
          >
            + Add First Item
          </button>
        </div>
      ) : (
        <div className="space-y-4 mb-6">
          {billItems.map((item, index) => {
            const selectedProduct = products.find(p => p.id === parseInt(item.product_id));
            // ✅ FILTER: Show only batches with quantity > 0
            const availableBatches = (selectedProduct?.batches || []).filter(batch =>
              batch.quantity > 0 || editingInvoice?.items?.some(invoiceItem =>
                Number(invoiceItem.product_id) === Number(selectedProduct?.id) &&
                invoiceItem.batch_number === batch.batch_number
              )
            );
            const itemTotal = item.quantity && item.selling_rate ? (parseInt(item.quantity) * parseFloat(item.selling_rate)).toFixed(2) : '0.00';

            return (
              <div key={index} className="bg-white border border-gray-200 rounded-lg p-5">
                <div className="flex justify-between items-center mb-4">
                  <span className="text-sm font-semibold text-gray-700">Item #{index + 1}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(index)}
                    className="text-red-600 hover:text-red-800 text-sm font-medium"
                  >
                    ✕ Remove
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="form-group">
                    <label className="form-label form-label-required text-xs">Product</label>
                    <select
                      value={item.product_id}
                      onChange={(e) => handleItemChange(index, 'product_id', e.target.value)}
                      className="input-field text-sm"
                    >
                      <option value="">Select product</option>
                      {products.map(p => {
                        const typeDisplay = p.product_type
                          .split('_')
                          .map(w => w.charAt(0).toUpperCase() + w.slice(1))
                          .join(' ');
                        return (
                          <option key={p.id} value={p.id}>
                            {p.name} ({typeDisplay})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label form-label-required text-xs">Batch</label>
                    <select
                      value={item.batch_number}
                      onChange={(e) => handleItemChange(index, 'batch_number', e.target.value)}
                      className="input-field text-sm"
                      disabled={!selectedProduct || availableBatches.length === 0}
                    >
                      <option value="">
                        {!selectedProduct ? 'Select product first' : availableBatches.length === 0 ? 'No batches available' : 'Select batch'}
                      </option>
                      {availableBatches.map((batch, bIdx) => (
                        <option key={bIdx} value={batch.batch_number}>
                          {batch.batch_number} (Qty: {batch.quantity})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label form-label-required text-xs">Quantity</label>
                    <input
                      type="number"
                      value={item.quantity}
                      onChange={(e) => handleItemChange(index, 'quantity', e.target.value)}
                      className="input-field text-sm hide-number-controls"
                      min="1"
                      placeholder="Qty"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label form-label-required text-xs">
                      Selling Rate (₹)
                      {item.selling_rate && item.original_selling_rate && 
                        Math.abs(parseFloat(item.selling_rate) - parseFloat(item.original_selling_rate)) > 0.01 && (
                          <span className="badge badge-warning ml-1 text-xs">EDITED</span>
                        )
                      }
                    </label>
                    <input
                      type="number"
                      value={item.selling_rate}
                      onChange={(e) => handleItemChange(index, 'selling_rate', e.target.value)}
                      className={`input-field text-sm hide-number-controls ${
                        item.selling_rate && item.original_selling_rate && 
                        Math.abs(parseFloat(item.selling_rate) - parseFloat(item.original_selling_rate)) > 0.01
                          ? 'bg-amber-50 border-amber-300'
                          : ''
                      }`}
                      step="0.01"
                      min="0.01"
                      placeholder="Price"
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label text-xs font-medium">Total (₹)</label>
                    <div className="input-field bg-green-50 border-green-300 text-lg font-bold text-green-700 flex items-center justify-center">
                      {itemTotal}
                    </div>
                  </div>
                </div>

                {/* Discount & GST Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4 pt-4 border-t border-gray-200">
                  <div className="form-group">
                    <label className="form-label text-xs">Discount (%)</label>
                    <input
                      type="number"
                      value={item.discount_percent}
                      onChange={(e) => handleItemChange(index, 'discount_percent', e.target.value)}
                      className="input-field text-sm"
                      min="0"
                      max="100"
                      step="0.01"
                      placeholder="Discount %"
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label text-xs font-medium">
                      GST (%)
                      {item.gst_percent && item.hsn_code && (
                        <span className="text-green-600 ml-1">✓ From HSN</span>
                      )}
                    </label>
                    <select
                      value={item.gst_percent}
                      onChange={(e) => handleItemChange(index, 'gst_percent', e.target.value)}
                      className={`input-field text-sm ${
                        item.gst_percent && item.hsn_code ? 'bg-green-50 border-green-300' : ''
                      }`}
                    >
                      <option value="">Select GST</option>
                      <option value="0">0% (Exempted)</option>
                      <option value="5">5%</option>
                      <option value="12">12%</option>
                      <option value="18">18%</option>
                      <option value="28">28%</option>
                    </select>
                  </div>

                  <div className="form-group lg:col-span-2">
                    <label className="form-label text-xs font-medium">HSN/SAC Code</label>
                    <div className={`input-field text-sm flex items-center justify-center ${
                      item.hsn_code 
                        ? 'bg-blue-50 border-blue-300 font-semibold text-blue-700' 
                        : 'bg-gray-50 text-gray-500'
                    }`}>
                      {item.hsn_code ? `${item.hsn_code} ✓` : 'No HSN Code'}
                    </div>
                  </div>
                </div>
                
                {/* Return Section */}
                <div className="mt-4 pt-4 border-t border-gray-200">
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.is_return || false}
                        onChange={(e) => handleItemChange(index, 'is_return', e.target.checked)}
                        className="w-4 h-4"
                      />
                      <span className="text-sm font-medium text-gray-700">Mark as Return</span>
                    </label>
                    
                    {item.is_return && (
                      <div className="flex-1">
                        <select
                          value={item.return_reason}
                          onChange={(e) => handleItemChange(index, 'return_reason', e.target.value)}
                          className="input-field text-sm"
                        >
                          <option value="">Select return reason</option>
                          <option value="Defective">Defective</option>
                          <option value="Expired">Expired</option>
                          <option value="Customer Request">Customer Request</option>
                          <option value="Wrong Item">Wrong Item</option>
                          <option value="Damaged Packaging">Damaged Packaging</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                    )}
                  </div>
                  {item.is_return && (
                    <div className="mt-2 p-3 bg-orange-50 border border-orange-200 rounded text-sm text-orange-700">
                      ⚠️ This item will be marked as a return. Stock quantity will be refunded to inventory.
                    </div>
                  )}
                </div>

                {item.original_selling_rate && (
                  <div className="text-xs text-gray-500 mt-2">
                    Original Rate: ₹{parseFloat(item.original_selling_rate).toFixed(2)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {billItems.length > 0 && (
        <button
          type="button"
          onClick={handleAddItem}
          className="btn-secondary mb-6"
        >
          + Add Another Item
        </button>
      )}

      {/* Info Box */}
      <div className="alert alert-info mb-6">
        <strong>How it works:</strong><br/>
        ✓ Selling Rate auto-populated from batch (can be edited per bill)<br/>
        ✓ Edited rates shown with EDITED label<br/>
        ✓ Quantity deducted from selected batch<br/>
        ✓ Billing total = Quantity × Final Selling Rate<br/>
        ✓ Cost Price is internal only (not shown in invoices)
      </div>

      {/* Summary */}
      {billItems.length > 0 && (
        <div className="bg-gray-50 p-5 rounded-lg border border-gray-200 mb-6">
          <div className="flex justify-between items-center">
            <span className="text-lg font-semibold text-gray-900">Invoice Summary:</span>
            <div className="text-right">
              <div className="text-sm text-gray-600">Total Items: <span className="font-semibold">{billItems.length}</span></div>
              <div className="text-2xl font-bold text-green-600">
                ₹{billItems.reduce((sum, item) => sum + (parseInt(item.quantity || 0) * parseFloat(item.selling_rate || 0)), 0).toFixed(2)}
              </div>
              <span className="text-xs text-gray-500">(Calculated before backend confirmation)</span>
            </div>
          </div>
          <div className="mt-4 max-w-sm">
            <label className="form-label">Amount Paid (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={formData.amount_paid}
              onChange={(e) => setFormData({ ...formData, amount_paid: e.target.value })}
              className="input-field hide-number-controls"
              placeholder="Leave blank to mark fully paid"
            />
            <p className="text-xs text-gray-500 mt-1">
              Enter the amount received now. Leave blank to mark the full invoice as paid.
            </p>
          </div>
        </div>
      )}

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={loading || billItems.length === 0}
          className="btn-primary"
        >
          {loading
            ? (editingInvoice ? '⏳ Updating...' : '⏳ Creating...')
            : (editingInvoice ? '✓ Update Invoice' : '✓ Create Invoice')}
        </button>
        {billItems.length === 0 && (
          <span className="text-sm text-gray-500 py-2">Add items to create an invoice</span>
        )}
      </div>
    </form>
  );
};

export default BillingForm;
