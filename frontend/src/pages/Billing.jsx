import React, { useRef, useState } from 'react';
import BillingForm from '../components/Billing/BillingForm';
import InvoiceHistory from '../components/Billing/InvoiceHistory';
import ErrorAlert from '../components/Common/ErrorAlert';
import { useInvoices } from '../context/InvoiceContext';

const Billing = () => {
  const { fetchInvoice } = useInvoices();
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [editError, setEditError] = useState('');
  const formRef = useRef(null);

  const handleBillingComplete = () => {
    setEditingInvoice(null);
  };

  const handleEditInvoice = async (invoiceId) => {
    setEditError('');
    try {
      const invoice = await fetchInvoice(invoiceId);
      if (!invoice) {
        throw new Error(`Invoice ${invoiceId} was not found`);
      }
      setEditingInvoice(invoice);
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      setEditError(error.message || 'Failed to load invoice for editing');
    }
  };

  return (
    <div className="space-y-8">
      {editError && <ErrorAlert error={editError} onDismiss={() => setEditError('')} />}
      <div ref={formRef}>
        <BillingForm
          key={editingInvoice?.id || 'new-invoice'}
          editingInvoice={editingInvoice}
          onCancelEdit={() => setEditingInvoice(null)}
          onBillingComplete={handleBillingComplete}
        />
      </div>
      <InvoiceHistory onEditInvoice={handleEditInvoice} />
    </div>
  );
};

export default Billing;
