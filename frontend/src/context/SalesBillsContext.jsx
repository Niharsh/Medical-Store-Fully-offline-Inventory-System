import React, { createContext, useContext, useState, useCallback } from 'react';

const SalesBillsContext = createContext();

export const SalesBillsProvider = ({ children }) => {
  const [salesBills, setSalesBills] = useState([]);
  const [summary, setSummary] = useState({ total_sales: 0, total_paid: 0, total_due: 0, bill_count: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [summaryError, setSummaryError] = useState(null);

  // Fetch all sales bills from SQLite
  const fetchSalesBills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!window?.api?.getInvoices) {
        throw new Error('window.api.getInvoices not available');
      }

      const response = await window.api.getInvoices();
      if (response && response.success === false) {
        throw new Error(response.message || 'Failed to fetch sales bills');
      }

      const data = response?.data?.results || response?.data || [];
      if (!Array.isArray(data)) {
        throw new Error('Invalid sales bills response');
      }
      setSalesBills(data);
    } catch (err) {
      const message = err.message || 'Failed to fetch sales bills';
      setError(message);
      console.error('[SalesBillsContext] fetchSalesBills error:', err);
      setSalesBills([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch sales summary from SQLite via IPC
  const fetchSummary = useCallback(async (period = 'month') => {
    setSummaryError(null);
    try {
      if (!window?.api?.getSalesOverview) {
        throw new Error('window.api.getSalesOverview not available');
      }

      const response = await window.api.getSalesOverview(period);
      if (response && response.success === false) {
        throw new Error(response.message || 'Failed to fetch sales summary');
      }

      setSummary({
        total_sales: response.data?.total_sales || 0,
        total_paid: response.data?.total_paid || 0,
        total_due: response.data?.total_due || 0,
        bill_count: response.data?.bill_count || 0,
      });
    } catch (err) {
      const message = err.message || 'Failed to fetch sales summary';
      setSummaryError(message);
      console.error('[SalesBillsContext] fetchSummary error:', err);
      // Set safe defaults on error
      setSummary({
        total_sales: 0,
        total_paid: 0,
        total_due: 0,
        bill_count: 0,
      });
    }
  }, []);

  // Persist the payment and keep the dashboard list in sync.
  const updateAmountPaid = useCallback(async (billId, amountPaid) => {
    try {
      if (!window?.api?.updateInvoicePayment) {
        throw new Error('window.api.updateInvoicePayment not available');
      }
      const response = await window.api.updateInvoicePayment(billId, amountPaid);
      if (response?.success === false) {
        throw new Error(response.message || 'Failed to update invoice payment');
      }
      const updatedBill = response?.data;
      if (!updatedBill) {
        throw new Error('Invoice payment update returned no invoice');
      }
      setSalesBills(prevBills =>
        prevBills.map(bill => bill.id === billId ? updatedBill : bill)
      );
      return updatedBill;
    } catch (err) {
      const message = err.message || 'Failed to update amount paid';
      setError(message);
      throw err;
    }
  }, []);

  // Search sales bills (local filtering)
  const searchSalesBills = useCallback(async (searchTerm) => {
    try {
      return await fetchSalesBills({ search: searchTerm });
    } catch (err) {
      const message = err.message || 'Failed to search bills';
      setError(message);
      throw err;
    }
  }, [fetchSalesBills]);

  return (
    <SalesBillsContext.Provider value={{
      salesBills,
      summary,
      loading,
      error,
      summaryError,
      fetchSalesBills,
      fetchSummary,
      updateAmountPaid,
      searchSalesBills
    }}>
      {children}
    </SalesBillsContext.Provider>
  );
};

export const useSalesBills = () => {
  const context = useContext(SalesBillsContext);
  if (!context) {
    throw new Error('useSalesBills must be used within SalesBillsProvider');
  }
  return context;
};
