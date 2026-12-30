import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Eye, EyeOff, KeyRound, ShieldCheck, UserCheck } from 'lucide-react';
import { AppSettings, Salesperson, SessionUser } from '../types';
import { authenticateUser } from '../store/inventoryEngine';
import { PWAInstallButton } from './PWAInstallButton';
import logisticsPhoto from '../assets/images/logistics_warehouse_portal_1797587701666.jpg';

interface LoginViewProps {
  salespersons: Salesperson[];
  settings: AppSettings;
  useSupabaseAuth?: boolean;
  onLoginSuccess: (user: SessionUser) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function LoginView({
  salespersons,
  settings,
  useSupabaseAuth = false,
  onLoginSuccess,
}: LoginViewProps) {
  const activeSalespersons = useMemo(
    () => salespersons.filter((s) => s.status === 'Active'),
    [salespersons]
  );

  const [role, setRole] = useState<'salesperson' | 'admin'>('salesperson');
  const [selectedSpId, setSelectedSpId] = useState<string>(activeSalespersons[0]?.id || '');
  const [adminEmail, setAdminEmail] = useState('admin@almas.app');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const urlInitDoneRef = useRef(false);

  const cancelPendingLogin = () => {
    reqIdRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setSubmitting(false);
  };

  useEffect(() => {
    return () => {
      cancelPendingLogin();
    };
  }, []);

  // Apply URL query parameters once on mount without resetting user's manual role switches
  useEffect(() => {
    if (urlInitDoneRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlRole = params.get('role');
    const urlSp = params.get('sp');
    if (urlRole === 'admin') {
      urlInitDoneRef.current = true;
      setRole('admin');
      return;
    }
    if (urlRole === 'salesperson') {
      setRole('salesperson');
      if (urlSp && activeSalespersons.some((s) => s.id === urlSp)) {
        setSelectedSpId(urlSp);
        urlInitDoneRef.current = true;
        return;
      }
      if (activeSalespersons.length > 0 && !urlSp) {
        urlInitDoneRef.current = true;
      }
    } else {
      urlInitDoneRef.current = true;
    }
  }, [activeSalespersons]);

  useEffect(() => {
    if (activeSalespersons.length === 0) {
      if (selectedSpId) setSelectedSpId('');
      return;
    }
    if (!activeSalespersons.some((s) => s.id === selectedSpId)) {
      setSelectedSpId(activeSalespersons[0].id);
    }
  }, [activeSalespersons, selectedSpId]);

  const handleRoleSwitch = (nextRole: 'salesperson' | 'admin') => {
    cancelPendingLogin();
    setRole(nextRole);
    setPin('');
    setShowPin(false);
    setError(null);
  };

  const handleSelectSalesperson = (spId: string) => {
    cancelPendingLogin();
    if (spId !== selectedSpId) {
      setPin('');
      setShowPin(false);
    }
    setSelectedSpId(spId);
    setError(null);
  };

  const runLogin = async (
    targetRole: 'salesperson' | 'admin',
    spId: string,
    cleanPin: string
  ) => {
    if (targetRole === 'salesperson' && !spId) {
      setError('Please select a salesperson.');
      return;
    }
    if (!cleanPin) {
      setError('Please enter your PIN.');
      return;
    }

    cancelPendingLogin();
    const myReqId = reqIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setSubmitting(true);

    try {
      const selectedSp = activeSalespersons.find((s) => s.id === spId);
      const emailOverride =
        targetRole === 'admin' ? adminEmail.trim() : selectedSp?.email || undefined;
      const res = await authenticateUser(
        targetRole,
        spId,
        cleanPin,
        controller.signal,
        emailOverride
      );
      if (reqIdRef.current !== myReqId) return;
      if (!res.success || !res.user) {
        setError(res.message || 'Authentication failed.');
        return;
      }
      onLoginSuccess(res.user);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (reqIdRef.current !== myReqId) return;
      setError('Unable to reach server. Please try again.');
    } finally {
      if (reqIdRef.current === myReqId) {
        abortRef.current = null;
        setSubmitting(false);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLogin(role, selectedSpId, pin.trim());
  };

  const handleQuickFill = (
    targetRole: 'salesperson' | 'admin',
    spId?: string,
    quickPin?: string
  ) => {
    setRole(targetRole);
    if (spId) setSelectedSpId(spId);
    setShowPin(false);
    setError(null);
    if (quickPin) {
      setPin(quickPin);
      void runLogin(targetRole, spId || '', quickPin.trim());
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-sky-50 via-[#F1F5FB] to-emerald-50/70 flex items-center justify-center px-4 py-8 lg:px-8">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_24px_60px_-24px_rgba(30,64,175,0.22)] lg:grid-cols-12">
        {/* Left Logistics Photo Showcase Panel */}
        <div className="relative min-h-[250px] lg:min-h-full overflow-hidden bg-[#0F172A] lg:col-span-6">
          <img
            src={logisticsPhoto}
            alt="ALMAS logistics and distribution warehouse"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/90 via-blue-950/35 to-teal-900/20"
          />
          <div className="relative z-10 flex h-full flex-col justify-between p-7 lg:p-10">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-teal-400 text-white shadow-lg">
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path d="M3 7.5L12 3l9 4.5-9 4.5-9-4.5z" />
                  <path d="M3 12.5L12 17l9-4.5" />
                  <path d="M3 17.5L12 22l9-4.5" />
                </svg>
              </div>
              <div>
                <p className="text-lg font-extrabold tracking-tight text-white">{settings.companyName}</p>
                <p className="text-xs font-semibold text-teal-200">Wholesale Order Portal</p>
              </div>
            </div>

            <div className="mt-8 lg:mt-0">
              <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-white lg:text-3xl text-balance">
                Fast mobile ordering with live stock protection.
              </h1>
              <p className="mt-2.5 text-sm text-slate-200/95 leading-relaxed max-w-sm">
                Browse packaging supplies, track availability in real time, and sync confirmed orders straight to the office dashboard.
              </p>
            </div>
          </div>
        </div>

        {/* Right Sign-In Form */}
        <div className="p-6 sm:p-8 lg:col-span-6 lg:p-10">
          <div className="mb-6 flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-blue-700">
                {settings.companyName} · Order Portal
              </p>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-[#0F172A]">
                Welcome back
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Choose mobile ordering for field salespersons or desktop operations for Admin.
              </p>
            </div>
            <PWAInstallButton />
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1.5 mb-5">
            <button
              type="button"
              onClick={() => handleRoleSwitch('salesperson')}
              className={`flex h-10 items-center justify-center gap-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                role === 'salesperson'
                  ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              <UserCheck className="h-4 w-4" />
              <span>Salesperson</span>
            </button>
            <button
              type="button"
              onClick={() => handleRoleSwitch('admin')}
              className={`flex h-10 items-center justify-center gap-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                role === 'admin'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Administrator</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {role === 'salesperson' && (
              <div>
                <p className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Select Salesperson
                </p>
                {activeSalespersons.length === 0 ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                    No active salespersons available. Sign in as Administrator to enable access.
                  </div>
                ) : (
                  <div
                    role="listbox"
                    aria-label="Select Salesperson"
                    className="grid max-h-[212px] gap-1.5 overflow-y-auto overscroll-contain p-0.5"
                  >
                    {activeSalespersons.map((sp) => {
                      const isSelected = sp.id === selectedSpId;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => handleSelectSalesperson(sp.id)}
                          className={`flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors touch-manipulation ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                              : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/70'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
                                isSelected ? 'bg-blue-700 text-white' : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {getInitials(sp.name)}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-bold text-[#0B1220]">
                                {sp.name}
                              </span>
                              <span className="block font-mono text-[11px] text-slate-500">
                                {sp.id}
                              </span>
                            </span>
                          </span>
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              isSelected
                                ? 'border-blue-700 bg-blue-700 text-white'
                                : 'border-slate-300 text-transparent'
                            }`}
                          >
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {role === 'admin' && useSupabaseAuth && (
              <div>
                <label
                  htmlFor="admin-email"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Admin Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@almas.app"
                  autoComplete="email"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-[#0B1220] focus:border-blue-700"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="access-pin"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {role === 'admin'
                  ? useSupabaseAuth
                    ? 'Admin Password'
                    : 'Admin PIN'
                  : 'Salesperson PIN'}
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="access-pin"
                  type={showPin ? 'text' : 'password'}
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder={
                    role === 'admin'
                      ? useSupabaseAuth
                        ? 'Enter Admin password'
                        : 'Enter Admin PIN'
                      : 'Enter your PIN'
                  }
                  autoComplete={useSupabaseAuth ? 'current-password' : 'off'}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-11 font-mono text-sm text-[#0B1220] focus:border-blue-700"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowPin((v) => !v)}
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  className="absolute right-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || (role === 'salesperson' && activeSalespersons.length === 0)}
              className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white shadow-sm transition-all active:scale-[0.99] disabled:opacity-50 whitespace-nowrap ${
                role === 'admin'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700'
                  : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700'
              }`}
            >
              <span>{submitting ? 'Logging in...' : 'Sign In'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {!useSupabaseAuth && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <p className="text-xs font-medium text-slate-500 mb-2.5">
                Quick Access Accounts
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeSalespersons.slice(0, 3).map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => handleQuickFill('salesperson', sp.id, sp.pin)}
                    className="flex h-10 items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-left text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/40 whitespace-nowrap"
                  >
                    <span className="truncate">{sp.name}</span>
                    <span className="font-mono text-[11px] font-medium text-slate-500">{sp.pin}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleQuickFill('admin', undefined, settings.adminPin)}
                  className="flex h-10 items-center justify-between rounded-xl border border-slate-300 bg-slate-900 px-3.5 text-left text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                >
                  <span>Admin Console</span>
                  <span className="font-mono text-[11px] text-slate-300">{settings.adminPin}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
