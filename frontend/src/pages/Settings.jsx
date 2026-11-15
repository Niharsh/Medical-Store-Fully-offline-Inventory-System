import React, { useEffect, useState } from 'react';
import { Database, CheckCircle, AlertCircle } from 'lucide-react';
import { useProducts } from '../context/ProductContext';
import ProductTypeManager from '../components/Product/ProductTypeManager';
import HSNManager from '../components/Product/HSNManager';
import ErrorAlert from '../components/Common/ErrorAlert';
import ShopDetails from "../components/Settings/ShopDetails";
import { useAuth } from '../context/AuthContext';


/**
 * Settings Page - Allows owner to manage product types, HSN codes, and other system settings
 */
const Settings = () => {
  const { rotateRecoveryKey } = useAuth();
  const { 
    productTypes, 
    hsns,
    fetchProductTypes,
    fetchHSNs,
    addProductType, 
    deleteProductType,
    addHSN,
    updateHSN,
    deleteHSN,
    loading,
    error 
  } = useProducts();
  const [localError, setLocalError] = useState('');
  
  // Database backup/restore state
  const [backupStatus, setBackupStatus] = useState('idle'); // 'idle', 'backing up', 'restoring', 'success', 'error'
  const [backupMessage, setBackupMessage] = useState('');
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [recoveryKeyMessage, setRecoveryKeyMessage] = useState('');
  const [recoveryKeyError, setRecoveryKeyError] = useState('');
  const [isUpdatingRecoveryKey, setIsUpdatingRecoveryKey] = useState(false);

  // Load product types and HSN codes on mount
  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      await Promise.all([
        fetchProductTypes(),
        fetchHSNs(),
      ]);
    } catch (err) {
      setLocalError('Failed to load settings data');
      console.error(err);
    }
  };

  const handleAddType = async (typeData) => {
    try {
      setLocalError('');
      await addProductType(typeData);
      return Promise.resolve();
    } catch (err) {
      throw err;
    }
  };

  const handleDeleteType = async (typeId) => {
    try {
      setLocalError('');
      await deleteProductType(typeId);
    } catch (err) {
      setLocalError(err.message || 'Failed to delete product type');
    }
  };

  const handleAddHSN = async (hsnData) => {
    try {
      setLocalError('');
      await addHSN(hsnData);
      return Promise.resolve();
    } catch (err) {
      throw err;
    }
  };

  const handleUpdateHSN = async (hsnCode, hsnData) => {
    try {
      setLocalError('');
      await updateHSN(hsnCode, hsnData);
      return Promise.resolve();
    } catch (err) {
      throw err;
    }
  };

  const handleDeleteHSN = async (hsnCode) => {
    try {
      setLocalError('');
      await deleteHSN(hsnCode);
    } catch (err) {
      setLocalError(err.message || 'Failed to delete HSN code');
    }
  };

  // Database Backup/Restore Handlers
  const handleBackup = async () => {
    try {
      setBackupStatus('backing up');
      setBackupMessage('');
      const result = await window.api.backupDatabase();
      
      if (result.success) {
        setBackupStatus('success');
        setBackupMessage(result.message || 'Database backed up successfully');
        // Auto-clear message after 5 seconds
        setTimeout(() => {
          setBackupStatus('idle');
          setBackupMessage('');
        }, 5000);
      } else {
        setBackupStatus('error');
        setBackupMessage(result.message || 'Failed to backup database');
      }
    } catch (err) {
      setBackupStatus('error');
      setBackupMessage(err.message || 'An error occurred during backup');
      console.error('Backup error:', err);
    }
  };

  const handleRestore = async () => {
    if (!showRestoreConfirm) {
      // First click: show confirmation
      setShowRestoreConfirm(true);
      return;
    }

    // Second click after confirmation
    try {
      setBackupStatus('restoring');
      setBackupMessage('');
      setShowRestoreConfirm(false);
      
      const result = await window.api.restoreDatabase();
      
      if (result.success) {
        setBackupStatus('success');
        setBackupMessage(result.message || 'Database restored successfully. App will restart...');
        // App will auto-relaunch from backend
      } else {
        setBackupStatus('error');
        setBackupMessage(result.message || 'Failed to restore database');
      }
    } catch (err) {
      setBackupStatus('error');
      setBackupMessage(err.message || 'An error occurred during restore');
      console.error('Restore error:', err);
    }
  };

  const handleCancelRestore = () => {
    setShowRestoreConfirm(false);
    setBackupStatus('idle');
    setBackupMessage('');
  };

  const handleUpdateRecoveryKey = async (event) => {
    event.preventDefault();
    setRecoveryKeyError('');
    setRecoveryKeyMessage('');
    setRecoveryKey('');
    setIsUpdatingRecoveryKey(true);
    try {
      const newKey = await rotateRecoveryKey(currentPassword);
      setRecoveryKey(newKey);
      setRecoveryKeyMessage(
        'New key created. Save it now; it will not be shown again. Any previous key is no longer valid.',
      );
      setCurrentPassword('');
    } catch (err) {
      setRecoveryKeyError(err.message || 'Could not update recovery key');
    } finally {
      setIsUpdatingRecoveryKey(false);
    }
  };

  const handleCopyRecoveryKey = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setRecoveryKeyMessage('Recovery key copied. Store it somewhere safe.');
    } catch {
      setRecoveryKeyError('Could not copy the key. Select and copy it manually.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold">Settings & Management</h1>
        <p className="text-gray-600 mt-2">
          Customize your inventory system and manage product types
        </p>
      </div>

      {/* Error Display */}
      {(localError || error) && (
        <ErrorAlert 
          error={localError || error} 
          onDismiss={() => setLocalError('')} 
        />
      )}
      {/* Shop Details Section */}
      <div className="card">
        <ShopDetails />
      </div>

      {/* Product Type Manager */}
      <div className="card">
        <ProductTypeManager
          productTypes={productTypes}
          onTypeAdded={handleAddType}
          onTypeDeleted={handleDeleteType}
          loading={loading}
        />
      </div>

      {/* HSN Manager */}
      <div className="card">
        <HSNManager
          hsns={hsns}
          onHSNAdded={handleAddHSN}
          onHSNUpdated={handleUpdateHSN}
          onHSNDeleted={handleDeleteHSN}
          loading={loading}
        />
      </div>

      <div className="card">
        <h3 className="text-lg font-semibold mb-2">Password Recovery Key</h3>
        <p className="text-sm text-gray-600 mb-4">
          Create or replace this computer&apos;s offline recovery key. Your current
          password is required. Save the new key securely; it is displayed only
          once and the previous key will stop working.
        </p>
        {recoveryKeyError && (
          <ErrorAlert
            error={recoveryKeyError}
            onDismiss={() => setRecoveryKeyError('')}
          />
        )}
        {recoveryKeyMessage && (
          <p className="mb-3 p-3 rounded bg-blue-50 border border-blue-200 text-blue-800 text-sm">
            {recoveryKeyMessage}
          </p>
        )}
        {recoveryKey && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-300 rounded">
            <code className="block break-all select-all text-sm">{recoveryKey}</code>
            <button
              type="button"
              onClick={handleCopyRecoveryKey}
              className="mt-3 px-3 py-2 bg-amber-700 text-white rounded hover:bg-amber-800 text-sm"
            >
              Copy recovery key
            </button>
          </div>
        )}
        <form onSubmit={handleUpdateRecoveryKey} className="flex flex-col sm:flex-row gap-3">
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            placeholder="Current password"
            aria-label="Current password"
            required
            className="flex-1 px-3 py-2 border border-gray-300 rounded"
          />
          <button
            type="submit"
            disabled={isUpdatingRecoveryKey}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-400"
          >
            {isUpdatingRecoveryKey ? 'Updating...' : 'Create / Replace Key'}
          </button>
        </form>
      </div>

      {/* Database Management Section */}
      <div className="card">
        <div className="flex items-center mb-4">
          <Database className="w-6 h-6 mr-2 text-blue-600" />
          <h3 className="text-lg font-semibold">Database Management</h3>
        </div>
        
        {/* Backup/Restore Status Message */}
        {backupMessage && (
          <div className={`mb-4 p-3 rounded flex items-center ${
            backupStatus === 'success' ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'
          }`}>
            {backupStatus === 'success' && <CheckCircle className="w-5 h-5 mr-2" />}
            {backupStatus === 'error' && <AlertCircle className="w-5 h-5 mr-2" />}
            <span className="text-sm">{backupMessage}</span>
          </div>
        )}

        {/* Restore Confirmation Modal */}
        {showRestoreConfirm && (
          <div className="mb-4 p-4 border border-yellow-300 bg-yellow-50 rounded">
            <p className="text-yellow-800 font-semibold mb-3">⚠️ Warning: This will replace your current database with the backup.</p>
            <p className="text-yellow-700 text-sm mb-4">This action cannot be undone. Make sure you want to proceed.</p>
            <div className="flex gap-3">
              <button
                onClick={handleRestore}
                disabled={backupStatus === 'restoring'}
                className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 disabled:bg-gray-400 text-sm font-medium"
              >
                {backupStatus === 'restoring' ? 'Restoring...' : 'Yes, Restore'}
              </button>
              <button
                onClick={handleCancelRestore}
                disabled={backupStatus === 'restoring'}
                className="px-4 py-2 bg-gray-300 text-gray-800 rounded hover:bg-gray-400 disabled:bg-gray-400 text-sm font-medium"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Backup/Restore Buttons */}
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              onClick={handleBackup}
              disabled={backupStatus === 'backing up' || backupStatus === 'restoring'}
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-400 font-medium"
            >
              {backupStatus === 'backing up' ? 'Backing up...' : 'Backup Database'}
            </button>
            <button
              onClick={handleRestore}
              disabled={backupStatus === 'backing up' || backupStatus === 'restoring' || showRestoreConfirm}
              className="px-4 py-2 bg-orange-600 text-white rounded hover:bg-orange-700 disabled:bg-gray-400 font-medium"
            >
              {backupStatus === 'restoring' ? 'Restoring...' : 'Restore Database'}
            </button>
          </div>
          
          <p className="text-gray-600 text-sm">
            💾 Backups are automatically saved when you close the app. Manual backups are saved to your chosen location.
          </p>
        </div>
      </div>
    </div>
  );
};

export default Settings;
