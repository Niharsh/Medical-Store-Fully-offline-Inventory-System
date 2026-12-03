import React, { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  MessageCircle,
  Pencil,
  PhoneCall,
  ReceiptText,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import ErrorAlert from '../components/Common/ErrorAlert';
import LoadingSpinner from '../components/Common/LoadingSpinner';
import { useInvoices } from '../context/InvoiceContext';

const customerFields = [
  { key: 'name', label: 'Customer name' },
  { key: 'phone', label: 'Phone number', type: 'tel' },
  { key: 'address', label: 'Billing address', multiline: true },
  { key: 'billing_gstin', label: 'Billing GSTIN' },
  { key: 'billing_state', label: 'Billing state' },
  { key: 'discount_percent', label: 'Discount (%)', type: 'number' },
  { key: 'shipping_contact_name', label: 'Shipping contact name' },
  { key: 'shipping_phone', label: 'Shipping phone', type: 'tel' },
  { key: 'shipping_address', label: 'Shipping address', multiline: true },
  { key: 'shipping_gstin', label: 'Shipping GSTIN' },
  { key: 'shipping_state', label: 'Shipping state' },
  { key: 'review_note', label: 'Notes', multiline: true },
];

const formatCurrency = (amount) =>
  `₹${Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (date) => {
  if (!date) return '—';
  const parsedDate = new Date(date);
  return Number.isNaN(parsedDate.getTime())
    ? '—'
    : parsedDate.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
};

const getWhatsAppPhone = (phone) => {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) digits = `91${digits.slice(1)}`;
  return digits;
};

const CustomerList = () => {
  const navigate = useNavigate();
  const { fetchInvoices } = useInvoices();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [search, setSearch] = useState('');
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [viewingCustomer, setViewingCustomer] = useState(null);
  const [formData, setFormData] = useState(null);

  const loadCustomers = async () => {
    setLoading(true);
    setError('');
    try {
      if (!window?.api?.getCustomerDirectory) {
        throw new Error('Customer directory is not available');
      }
      const response = await window.api.getCustomerDirectory();
      if (!response?.success) {
        throw new Error(response?.message || 'Failed to load customers');
      }
      setCustomers(response.data?.customers || []);
    } catch (loadError) {
      setError(loadError.message || 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const filteredCustomers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return customers;
    return customers.filter((customer) =>
      [
        customer.name,
        customer.phone,
        customer.billing_gstin,
        customer.address,
      ].some((value) => String(value || '').toLocaleLowerCase().includes(query)),
    );
  }, [customers, search]);

  const startEditing = (customer) => {
    setViewingCustomer(null);
    setEditingCustomer(customer);
    setFormData({
      name: customer.name || '',
      phone: customer.phone || '',
      address: customer.address || '',
      billing_gstin: customer.billing_gstin || '',
      billing_state: customer.billing_state || '',
      discount_percent: String(customer.discount_percent ?? 0),
      shipping_contact_name: customer.shipping_contact_name || '',
      shipping_phone: customer.shipping_phone || '',
      shipping_address: customer.shipping_address || '',
      shipping_gstin: customer.shipping_gstin || '',
      shipping_state: customer.shipping_state || '',
      review_note: customer.review_note || '',
    });
    setError('');
    setDialogError('');
  };

  const closeDialog = () => {
    if (saving || deleting) return;
    setEditingCustomer(null);
    setViewingCustomer(null);
    setFormData(null);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    setDialogError('');
    try {
      if (!window?.api?.updateCustomer) {
        throw new Error('Customer editing is not available');
      }
      const response = await window.api.updateCustomer(editingCustomer.id, formData);
      if (!response?.success) {
        throw new Error(response?.message || 'Failed to update customer');
      }
      setEditingCustomer(null);
      setFormData(null);
      await Promise.all([loadCustomers(), fetchInvoices()]);
    } catch (saveError) {
      setDialogError(saveError.message || 'Failed to update customer');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const confirmed = window.confirm(
      `Delete ${editingCustomer.name}'s customer profile? Existing invoices will remain in your records.`,
    );
    if (!confirmed) return;

    setDeleting(true);
    setDialogError('');
    try {
      if (!window?.api?.deleteCustomer) {
        throw new Error('Customer deletion is not available');
      }
      const response = await window.api.deleteCustomer(editingCustomer.id);
      if (!response?.success) {
        throw new Error(response?.message || 'Failed to delete customer');
      }
      setEditingCustomer(null);
      setFormData(null);
      await loadCustomers();
    } catch (deleteError) {
      setDialogError(deleteError.message || 'Failed to delete customer');
    } finally {
      setDeleting(false);
    }
  };

  const handleWhatsApp = async (phone) => {
    const normalizedPhone = getWhatsAppPhone(phone);
    if (!normalizedPhone) {
      setError('This customer does not have a valid phone number');
      return;
    }
    try {
      const response = await window.api.openWhatsApp(normalizedPhone);
      if (!response?.success) {
        throw new Error(response?.message || 'Could not open WhatsApp');
      }
    } catch (whatsAppError) {
      setError(whatsAppError.message || 'Could not open WhatsApp');
    }
  };

  const handleCall = async (phone) => {
    try {
      const response = await window.api.callCustomer(phone);
      if (!response?.success) {
        throw new Error(response?.message || 'Could not start a call');
      }
    } catch (callError) {
      setError(callError.message || 'Could not start a call');
    }
  };

  if (loading) return <LoadingSpinner />;

  const activeCustomer = editingCustomer || viewingCustomer;
  const isEditing = Boolean(editingCustomer);

  return (
    <section className="space-y-5">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Customers</h1>
        <p className="mt-1 text-gray-600">
          View customer details, invoice history, and contact options.
        </p>
      </div>

      {error && <ErrorAlert error={error} onDismiss={() => setError('')} />}

      <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-gray-900">Customer List</h2>
            <p className="mt-1 text-sm text-gray-500">
              {filteredCustomers.length} {filteredCustomers.length === 1 ? 'customer' : 'customers'}
            </p>
          </div>
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, phone, or GSTIN"
              aria-label="Search customers"
              className="input-field pl-10"
            />
          </div>
        </div>

        {filteredCustomers.length === 0 ? (
          <div className="border-t border-gray-100 px-4 py-12 text-center">
            <ReceiptText className="mx-auto h-9 w-9 text-gray-300" />
            <h3 className="mt-3 font-semibold text-gray-900">
              {search ? 'No matching customers' : 'No customers found'}
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {search
                ? 'Try another name, phone number, or GSTIN.'
                : 'Customers appear here when saved or when an invoice is created.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-gray-200">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="bg-gray-100 text-gray-800">
                <tr>
                  <th className="px-3 py-3 font-semibold">Customer</th>
                  <th className="px-3 py-3 font-semibold">Phone</th>
                  <th className="px-3 py-3 font-semibold">Billing address</th>
                  <th className="px-3 py-3 text-center font-semibold">Invoices</th>
                  <th className="px-3 py-3 text-right font-semibold">Total billed</th>
                  <th className="px-3 py-3 text-center font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.map((customer) => (
                  <tr key={customer.id} className="border-b border-gray-200 hover:bg-gray-50">
                    <td className="px-3 py-3 font-medium text-gray-900">
                      {customer.name || customer.customer_name || 'Unnamed customer'}
                    </td>
                    <td className="px-3 py-3 text-gray-700">{customer.phone || '—'}</td>
                    <td className="max-w-[360px] truncate px-3 py-3 text-gray-600" title={customer.address || ''}>
                      {customer.address || '—'}
                    </td>
                    <td className="px-3 py-3 text-center">{customer.invoice_count || 0}</td>
                    <td className="px-3 py-3 text-right font-medium text-gray-900">
                      {formatCurrency(customer.total_billed)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingCustomer(customer)}
                          className="inline-flex items-center gap-1 rounded-md bg-slate-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditing(customer)}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleWhatsApp(customer.phone)}
                          disabled={!customer.phone}
                          title="Open WhatsApp chat"
                          className="inline-flex items-center gap-1 rounded-md bg-green-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCall(customer.phone)}
                          disabled={!customer.phone}
                          className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <PhoneCall className="h-3.5 w-3.5" />
                          Call
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {activeCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-gray-950/50 p-4 sm:p-8"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-dialog-title"
            className="my-auto w-full max-w-5xl rounded-xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-gray-200 px-6 py-5">
              <div>
                <h2 id="customer-dialog-title" className="text-2xl font-semibold text-gray-900">
                  {isEditing ? 'Edit Customer' : 'Customer Details'}
                </h2>
                {isEditing && (
                  <p className="mt-1 text-sm text-gray-500">
                    Updated name, phone, license, and address will also appear on existing invoices.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeDialog}
                disabled={saving || deleting}
                aria-label="Close customer details"
                className="rounded p-1 text-gray-500 hover:bg-gray-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {dialogError && (
              <p role="alert" className="mx-6 mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                {dialogError}
              </p>
            )}

            {isEditing ? (
              <form onSubmit={handleSave}>
                <div className="grid gap-x-5 gap-y-4 px-6 py-5 sm:grid-cols-2">
                  {customerFields.map((field) => (
                    <label className="block" key={field.key}>
                      <span className="mb-1 block text-sm font-medium text-gray-700">
                        {field.label}
                      </span>
                      {field.multiline ? (
                        <textarea
                          rows={2}
                          value={formData[field.key]}
                          onChange={(event) =>
                            setFormData((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                          }
                          className="input-field"
                        />
                      ) : (
                        <input
                          type={field.type || 'text'}
                          min={field.type === 'number' ? '0' : undefined}
                          max={field.type === 'number' ? '100' : undefined}
                          step={field.type === 'number' ? '0.1' : undefined}
                          required={field.key === 'name'}
                          autoFocus={field.key === 'name'}
                          value={formData[field.key]}
                          onChange={(event) =>
                            setFormData((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                          }
                          className="input-field"
                        />
                      )}
                    </label>
                  ))}
                </div>
                <div className="flex justify-end gap-3 border-t border-gray-200 px-6 py-4">
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={saving || deleting}
                    className="mr-auto inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" />
                    {deleting ? 'Deleting...' : 'Delete Customer'}
                  </button>
                  <button type="button" onClick={closeDialog} disabled={saving || deleting} className="btn-secondary">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving || deleting} className="btn-primary">
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="grid gap-x-5 gap-y-4 px-6 py-5 sm:grid-cols-2">
                {customerFields.map((field) => {
                  const value = viewingCustomer[field.key];
                  const displayValue = field.key === 'discount_percent' && value !== null && value !== undefined
                    ? `${value}%`
                    : value || '—';
                  return (
                    <div key={field.key}>
                      <p className="text-sm font-medium text-gray-700">{field.label}</p>
                      <p className="mt-1 min-h-10 whitespace-pre-wrap rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-800">
                        {displayValue}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="border-t border-gray-200 px-6 py-5">
              <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-gray-900">
                <ReceiptText className="h-5 w-5 text-blue-600" />
                Invoice History ({activeCustomer.invoice_count || 0})
              </h3>
              {!activeCustomer.invoices?.length ? (
                <p className="rounded-lg bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
                  No invoices found for this customer.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left text-sm">
                    <thead className="bg-gray-100 text-gray-800">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">Invoice #</th>
                        <th className="px-3 py-2.5 font-semibold">Date</th>
                        <th className="px-3 py-2.5 text-center font-semibold">Items</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeCustomer.invoices.map((invoice) => (
                        <tr key={invoice.id} className="border-b border-gray-200">
                          <td className="px-3 py-3 font-medium text-gray-900">
                            INV-{invoice.id}
                          </td>
                          <td className="px-3 py-3 text-gray-600">
                            {formatDate(invoice.created_at)}
                          </td>
                          <td className="px-3 py-3 text-center">{invoice.item_count || 0}</td>
                          <td className="px-3 py-3 text-right">
                            {formatCurrency(invoice.total_amount)}
                          </td>
                          <td className="px-3 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => navigate(`/billing/invoices/${invoice.id}`)}
                              className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                            >
                              View Invoice
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default CustomerList;
