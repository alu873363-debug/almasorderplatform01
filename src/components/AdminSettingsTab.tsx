import { useState } from 'react';
import { FileSpreadsheet, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { AppSettings, DistributionDatabase } from '../types';
import { exportGoogleSheetReadyWorkbook } from '../utils/excel';

interface AdminSettingsTabProps {
  db: DistributionDatabase;
  settings: AppSettings;
  useSupabaseAuth?: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetDemo: () => void;
  onToast: (msg: string) => void;
}

export function AdminSettingsTab({
  db,
  settings,
  useSupabaseAuth = false,
  onUpdateSettings,
  onResetDemo,
  onToast,
}: AdminSettingsTabProps) {
  const [companyName, setCompanyName] = useState(settings.companyName);
  const [currency, setCurrency] = useState(settings.currency);
  const [adminPin, setAdminPin] = useState(settings.adminPin);
  const [lowStockThreshold, setLowStockThreshold] = useState(String(settings.lowStockThreshold));
  const [confirmReset, setConfirmReset] = useState(false);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const patch: Partial<AppSettings> = {
      companyName: companyName.trim() || 'ALMAS',
      currency: (currency.trim() || 'AED').toUpperCase(),
      lowStockThreshold: Math.max(1, Number(lowStockThreshold) || 15),
    };
    if (!useSupabaseAuth) {
      patch.adminPin = adminPin.trim() || 'admin123';
    }
    onUpdateSettings(patch);
    onToast('Settings saved');
  };

  return (
    <div className="space-y-5">
      <div className="surface-card rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 mb-5">
          <div>
            <h2 className="text-base font-bold text-[#0B1220]">Workspace &amp; Security Settings</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {useSupabaseAuth
                ? 'Configure your company title, currency code, low-stock alert threshold, and Excel backup export.'
                : 'Configure your company title, currency code, Admin PIN, and low-stock alert threshold.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const file = exportGoogleSheetReadyWorkbook(db);
                onToast(`Downloaded ${file}`);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              <span>Export Backup Workbook (.xlsx)</span>
            </button>
            {!useSupabaseAuth &&
              (!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-[#0B1220] whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Catalog &amp; Data</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onResetDemo();
                      setConfirmReset(false);
                      onToast('Database reset to initial 92-product catalog');
                    }}
                    className="h-9 rounded-xl bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="h-9 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              ))}
          </div>
        </div>

        <form
          onSubmit={handleSaveSettings}
          className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${
            useSupabaseAuth ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
          }`}
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Company Name</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Currency Code</label>
            <input
              type="text"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm uppercase"
            />
          </div>
          {!useSupabaseAuth && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Admin PIN</label>
              <input
                type="text"
                value={adminPin}
                onChange={(e) => setAdminPin(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Low Stock Alert (&le;)</label>
            <input
              type="number"
              min={1}
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-full flex flex-wrap items-center justify-between gap-3 pt-1">
            {useSupabaseAuth ? (
              <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Admin password and database security are protected by Supabase Auth &amp; RLS.</span>
              </p>
            ) : (
              <span />
            )}
            <button
              type="submit"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
            >
              <Save className="h-4 w-4" />
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
