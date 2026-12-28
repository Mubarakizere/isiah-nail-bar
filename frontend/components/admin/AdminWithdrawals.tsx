"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowsClockwise,
  Bank,
  CaretLeft,
  CaretRight,
  CheckCircle,
  Clock,
  Copy,
  DeviceMobile,
  Info,
  PaperPlaneTilt,
  ShieldCheck,
  Wallet,
  Warning,
  X,
  XCircle,
} from "@phosphor-icons/react";
import AdminHeader from "@/components/admin/AdminHeader";

interface WalletBalanceData {
  currency: string;
  balance: number;
  disbursementFeeAmount: number;
}

interface ProviderOption {
  code: string;
  label: string;
  kind: "mobile" | "bank";
  hint: string;
}

interface WithdrawalRecord {
  id: number;
  request_id: string;
  disbursement_id: number | null;
  disbursement_ref: string | null;
  destination_provider: string;
  recipient_account: string;
  amount: number;
  fee_amount: number;
  total_deducted: number;
  currency: string;
  status: string;
  notes: string | null;
  last_error: string | null;
  retry_count: number;
  can_retry: boolean;
  initiated_by: { id: number; name: string; email: string } | null;
  last_attempted_at: string | null;
  settled_at: string | null;
  created_at: string | null;
  created_ago: string | null;
}

interface WithdrawalsStats {
  total: number;
  completed: number;
  pending: number;
  uncertain: number;
  failed: number;
  total_disbursed: number;
  reserved_amount: number;
}

interface WithdrawalsResponse {
  success: boolean;
  configured: boolean;
  has_access_key: boolean;
  has_secret_key: boolean;
  providers: ProviderOption[];
  limits: { min_amount: number; max_amount: number; currency: string };
  data: WithdrawalRecord[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
  stats: WithdrawalsStats;
}

const DEFAULT_PROVIDERS: ProviderOption[] = [
  { code: "MTN", label: "MTN Mobile Money", kind: "mobile", hint: "078 / 079 phone number" },
  { code: "AIRTEL", label: "Airtel Money", kind: "mobile", hint: "072 / 073 phone number" },
  { code: "BK", label: "Bank of Kigali (BK)", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "EQUITY", label: "Equity Bank Rwanda", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "GTBANK", label: "GTBank Rwanda", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "I&M", label: "I&M Bank Rwanda", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "BOA", label: "Bank of Africa (BOA)", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "BPR", label: "BPR Bank Rwanda", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "ECOBANK", label: "Ecobank Rwanda", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "ACCESS", label: "Access Bank Rwanda", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "COGEBANQUE", label: "Cogebanque", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "BRD", label: "Development Bank of Rwanda (BRD)", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "AB BANK", label: "AB Bank Rwanda", kind: "bank", hint: "Bank account number (keep leading zeros)" },
  { code: "UNGUKA", label: "Unguka Bank", kind: "bank", hint: "Bank account number (keep leading zeros)" },
];

const EMPTY_META = { current_page: 1, last_page: 1, per_page: 15, total: 0 };
const EMPTY_STATS: WithdrawalsStats = {
  total: 0,
  completed: 0,
  pending: 0,
  uncertain: 0,
  failed: 0,
  total_disbursed: 0,
  reserved_amount: 0,
};

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("token");
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function readJson(response: Response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 202) {
    const validation = payload.errors ? Object.values(payload.errors).flat().join(" ") : "";
    throw new Error(validation || payload.message || "The request could not be completed.");
  }
  return payload;
}

function formatRwf(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${new Intl.NumberFormat("en-RW").format(value)} RWF`;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(parsed);
}

function statusPillClass(status: string): string {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "PENDING":
    case "WAITING_FOR_SETTLEMENT":
    case "INITIATED":
      return "bg-amber-50 text-amber-800 ring-amber-200";
    case "UNCERTAIN":
      return "bg-orange-50 text-orange-800 ring-orange-300";
    case "FAILED":
    case "REJECTED":
      return "bg-rose-50 text-rose-700 ring-rose-200";
    default:
      return "bg-gray-100 text-gray-700 ring-gray-200";
  }
}

function generateRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

export default function AdminWithdrawals() {
  const [configured, setConfigured] = useState(false);
  const [hasAccessKey, setHasAccessKey] = useState(false);
  const [hasSecretKey, setHasSecretKey] = useState(false);

  const [balanceData, setBalanceData] = useState<WalletBalanceData | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [balanceError, setBalanceError] = useState<string | null>(null);

  const [providers, setProviders] = useState<ProviderOption[]>(DEFAULT_PROVIDERS);
  const [limits, setLimits] = useState({ min_amount: 500, max_amount: 10_000_000, currency: "RWF" });
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [meta, setMeta] = useState(EMPTY_META);
  const [stats, setStats] = useState<WithdrawalsStats>(EMPTY_STATS);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [destinationProvider, setDestinationProvider] = useState("MTN");
  const [recipientAccount, setRecipientAccount] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const [draftRequestId, setDraftRequestId] = useState<string>(() => generateRequestId());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<WithdrawalRecord | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  const fetchBalance = useCallback(async (signal?: AbortSignal) => {
    setBalanceLoading(true);
    setBalanceError(null);
    try {
      const response = await fetch("/api/v1/admin/withdrawals/balance", {
        headers: authHeaders(),
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const result = await readJson(response);
      if (signal?.aborted) return;
      setConfigured(Boolean(result.configured));
      setHasAccessKey(Boolean(result.has_access_key));
      setHasSecretKey(Boolean(result.has_secret_key));
      setBalanceData(result.data ?? null);
    } catch (error) {
      if (signal?.aborted) return;
      setBalanceError(error instanceof Error ? error.message : "Could not load wallet balance.");
      setBalanceData(null);
    } finally {
      if (!signal?.aborted) setBalanceLoading(false);
    }
  }, []);

  const fetchWithdrawals = useCallback(async (signal?: AbortSignal) => {
    setListLoading(true);
    setListError(null);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      const response = await fetch(`/api/v1/admin/withdrawals?${params.toString()}`, {
        headers: authHeaders(),
        credentials: "same-origin",
        cache: "no-store",
        signal,
      });
      const result = (await readJson(response)) as WithdrawalsResponse;
      if (signal?.aborted) return;
      setConfigured(Boolean(result.configured));
      setHasAccessKey(Boolean(result.has_access_key));
      setHasSecretKey(Boolean(result.has_secret_key));
      if (Array.isArray(result.providers) && result.providers.length > 0) {
        setProviders(result.providers);
      }
      if (result.limits) setLimits(result.limits);
      setWithdrawals(Array.isArray(result.data) ? result.data : []);
      setMeta(result.meta || EMPTY_META);
      setStats(result.stats || EMPTY_STATS);
    } catch (error) {
      if (signal?.aborted) return;
      setListError(error instanceof Error ? error.message : "Could not load withdrawals.");
      setWithdrawals([]);
    } finally {
      if (!signal?.aborted) setListLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchBalance(controller.signal);
    return () => controller.abort();
  }, [fetchBalance]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWithdrawals(controller.signal);
    return () => controller.abort();
  }, [fetchWithdrawals]);

  const activeProvider = useMemo(
    () => providers.find((item) => item.code === destinationProvider) ?? providers[0],
    [providers, destinationProvider]
  );

  const mobileProviders = useMemo(() => providers.filter((p) => p.kind === "mobile"), [providers]);
  const bankProviders = useMemo(() => providers.filter((p) => p.kind === "bank"), [providers]);

  const parsedAmount = useMemo(() => {
    if (!amountInput.trim()) return 0;
    const numeric = Number(amountInput);
    return Number.isInteger(numeric) ? numeric : NaN;
  }, [amountInput]);

  const currentFee = balanceData?.disbursementFeeAmount ?? 0;
  const totalDeducted = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount + currentFee : 0;
  const exceedsBalance = balanceData !== null && totalDeducted > balanceData.balance;

  const validateBeforeConfirm = (): string | null => {
    if (!configured) {
      return "Add WEFLEXFY_COMPANY_ACCESS_KEY and WEFLEXFY_COMPANY_SECRET_KEY in backend/.env first.";
    }
    if (!balanceData) {
      return "Refresh the company wallet balance before submitting a withdrawal.";
    }
    const trimmedAccount = activeProvider.kind === "mobile"
      ? recipientAccount.replace(/\s+/g, "")
      : recipientAccount.trim();
    if (!trimmedAccount) {
      return activeProvider.kind === "mobile"
        ? "Enter the recipient mobile money phone number."
        : "Enter the recipient bank account number.";
    }
    if (destinationProvider === "MTN" && !/^(?:\+?250|0)7[89]\d{7}$/.test(trimmedAccount)) {
      return "MTN numbers must start with 078 or 079 (local, 250, or +250 format).";
    }
    if (destinationProvider === "AIRTEL" && !/^(?:\+?250|0)7[23]\d{7}$/.test(trimmedAccount)) {
      return "Airtel numbers must start with 072 or 073 (local, 250, or +250 format).";
    }
    if (activeProvider.kind === "bank" && !/^[A-Za-z0-9._+-]{1,40}$/.test(trimmedAccount)) {
      return "Bank accounts allow 1–40 letters, digits, hyphens, underscores, dots, or plus signs.";
    }
    if (!Number.isInteger(parsedAmount) || parsedAmount < limits.min_amount || parsedAmount > limits.max_amount) {
      return `Enter a whole amount between ${formatRwf(limits.min_amount)} and ${formatRwf(limits.max_amount)}.`;
    }
    if (exceedsBalance) {
      return `Insufficient wallet balance: ${formatRwf(totalDeducted)} required (${formatRwf(parsedAmount)} + ${formatRwf(currentFee)} fee).`;
    }
    return null;
  };

  const handleOpenConfirm = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const error = validateBeforeConfirm();
    if (error) {
      setFormError(error);
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (!balanceData) return;
    setSubmitting(true);
    setFormError(null);
    const cleanAccount = activeProvider.kind === "mobile"
      ? recipientAccount.replace(/\s+/g, "")
      : recipientAccount.trim();

    try {
      const response = await fetch("/api/v1/admin/withdrawals", {
        method: "POST",
        headers: {
          ...authHeaders(),
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          destination_provider: destinationProvider,
          recipient_account: cleanAccount,
          amount: parsedAmount,
          expected_fee_amount: balanceData.disbursementFeeAmount,
          request_id: draftRequestId,
          notes: notes.trim() || null,
        }),
      });
      const result = await readJson(response);
      setConfirmOpen(false);

      if (response.status === 202 || result.uncertain) {
        setFormError(
          result.message || "Gateway outcome was uncertain. Use 'Retry Same ID' in the history table instead of submitting a new payout."
        );
        setDraftRequestId(generateRequestId());
      } else {
        showToast(result.message || "Withdrawal queued with WeFlexy.");
        setRecipientAccount("");
        setAmountInput("");
        setNotes("");
        setDraftRequestId(generateRequestId());
      }

      window.dispatchEvent(new Event("admin-sidebar-refresh"));
      void Promise.all([fetchBalance(), fetchWithdrawals()]);
    } catch (error) {
      setConfirmOpen(false);
      const message = error instanceof Error ? error.message : "Withdrawal could not be submitted.";
      setFormError(message);
      // Refresh balance in case the fixed disbursement fee changed (HTTP 400) or request was rejected.
      setDraftRequestId(generateRequestId());
      void Promise.all([fetchBalance(), fetchWithdrawals()]);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryUncertain = async (record: WithdrawalRecord) => {
    setRetryingId(record.id);
    setFormError(null);
    try {
      const response = await fetch(`/api/v1/admin/withdrawals/${record.id}/retry`, {
        method: "POST",
        headers: authHeaders(),
        credentials: "same-origin",
      });
      const result = await readJson(response);
      if (response.status === 202 || result.uncertain) {
        setFormError(result.message || "Still awaiting a confirmed response. Try again shortly with the same request ID.");
      } else {
        showToast(result.message || "Withdrawal accepted using original request ID.");
      }
      window.dispatchEvent(new Event("admin-sidebar-refresh"));
      void Promise.all([fetchBalance(), fetchWithdrawals()]);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Retry failed.");
      void Promise.all([fetchBalance(), fetchWithdrawals()]);
    } finally {
      setRetryingId(null);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied.`);
    } catch {
      showToast(`Could not copy ${label}.`);
    }
  };

  const firstResult = meta.total === 0 ? 0 : (meta.current_page - 1) * meta.per_page + 1;
  const lastResult = Math.min(meta.current_page * meta.per_page, meta.total);

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-gray-50 pb-16">
      <AdminHeader
        title="Wallet & Withdrawals"
        subtitle="Disburse company wallet funds to Rwanda mobile money or bank accounts"
      />

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[100] max-w-[calc(100vw-2.5rem)] rounded-xl bg-gray-900 px-4 py-3 text-xs font-semibold text-white shadow-xl"
        >
          {toast}
        </div>
      )}

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
        {!configured && (
          <section className="rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-950 shadow-2xs sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 rounded-lg bg-amber-100 p-2 text-amber-700">
                  <Info size={18} />
                </span>
                <div className="space-y-1.5">
                  <h2 className="text-sm font-bold text-amber-950">
                    Company withdrawal keys are not configured yet
                  </h2>
                  <p className="leading-relaxed text-amber-900">
                    Payment collection uses your <strong>App keys</strong>, but wallet withdrawals require your{" "}
                    <strong>Company keys</strong> from{" "}
                    <span className="font-semibold">Weflexfy Dashboard &rarr; Companies &rarr; Integration</span>{" "}
                    (company must be active, approved, and wallet-enabled).
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-medium">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${hasAccessKey ? "bg-emerald-100 text-emerald-800" : "bg-white text-amber-900 ring-1 ring-amber-300"}`}>
                      {hasAccessKey ? <CheckCircle size={13} /> : <Clock size={13} />}
                      WEFLEXFY_COMPANY_ACCESS_KEY
                    </span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${hasSecretKey ? "bg-emerald-100 text-emerald-800" : "bg-white text-amber-900 ring-1 ring-amber-300"}`}>
                      {hasSecretKey ? <CheckCircle size={13} /> : <Clock size={13} />}
                      WEFLEXFY_COMPANY_SECRET_KEY
                    </span>
                  </div>
                </div>
              </div>
              <Link
                href="/admin/webhooks"
                className="inline-flex shrink-0 items-center justify-center rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
              >
                View Webhook Logs
              </Link>
            </div>
          </section>
        )}

        {/* KPI Cards */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-4 shadow-2xs">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Wallet Balance</p>
              <p className="mt-1 truncate text-xl font-bold tabular-nums text-gray-900">
                {balanceLoading ? "Loading…" : balanceData ? formatRwf(balanceData.balance) : "Unavailable"}
              </p>
              {balanceError && <p className="mt-0.5 truncate text-[11px] text-rose-600">{balanceError}</p>}
            </div>
            <button
              type="button"
              onClick={() => void fetchBalance()}
              disabled={balanceLoading}
              title="Refresh balance"
              aria-label="Refresh wallet balance"
              className="shrink-0 rounded-lg bg-blue-50 p-2.5 text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
            >
              <ArrowsClockwise size={18} className={balanceLoading ? "animate-spin" : ""} />
            </button>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-4 shadow-2xs">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Fixed Payout Fee</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-gray-900">
                {balanceLoading ? "—" : balanceData ? formatRwf(balanceData.disbursementFeeAmount) : "—"}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">Added on top of payout amount</p>
            </div>
            <span className="rounded-lg bg-gray-100 p-2.5 text-gray-700">
              <Wallet size={18} />
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-4 shadow-2xs">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Pending / Reserved</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-gray-900">
                {listLoading ? "—" : stats.pending}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">
                {listLoading ? "" : `${formatRwf(stats.reserved_amount)} reserved`}
              </p>
            </div>
            <span className="rounded-lg bg-amber-50 p-2.5 text-amber-700">
              <Clock size={18} />
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-4 shadow-2xs">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Total Disbursed</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-gray-900">
                {listLoading ? "—" : formatRwf(stats.total_disbursed)}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">
                {listLoading ? "" : `${stats.completed} completed payout${stats.completed === 1 ? "" : "s"}`}
              </p>
            </div>
            <span className="rounded-lg bg-emerald-50 p-2.5 text-emerald-700">
              <CheckCircle size={18} />
            </span>
          </div>
        </section>

        <div className="grid gap-5 xl:grid-cols-12">
          {/* Payout Form */}
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-2xs xl:col-span-5">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-gray-900">Initiate Withdrawal</h2>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  Admin-only disbursement from company wallet
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-[10px] font-semibold text-gray-700">
                <ShieldCheck size={13} className="text-emerald-600" />
                Admin Only
              </span>
            </div>

            <form onSubmit={handleOpenConfirm} className="mt-4 space-y-4">
              <div>
                <label htmlFor="withdrawal-provider" className="block text-xs font-semibold text-gray-700">
                  Destination Provider
                </label>
                <select
                  id="withdrawal-provider"
                  value={destinationProvider}
                  onChange={(event) => {
                    setDestinationProvider(event.target.value);
                    setFormError(null);
                  }}
                  className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs font-medium text-gray-900 outline-none transition focus:border-gray-900"
                >
                  <optgroup label="Mobile Money">
                    {mobileProviders.map((provider) => (
                      <option key={provider.code} value={provider.code}>
                        {provider.label} ({provider.code})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Rwanda Banks">
                    {bankProviders.map((provider) => (
                      <option key={provider.code} value={provider.code}>
                        {provider.label} ({provider.code})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div>
                <label htmlFor="withdrawal-account" className="block text-xs font-semibold text-gray-700">
                  {activeProvider.kind === "mobile" ? "Mobile Money Phone Number" : "Bank Account Number"}
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                    {activeProvider.kind === "mobile" ? <DeviceMobile size={16} /> : <Bank size={16} />}
                  </span>
                  <input
                    id="withdrawal-account"
                    type="text"
                    inputMode={activeProvider.kind === "mobile" ? "tel" : "text"}
                    autoComplete="off"
                    value={recipientAccount}
                    onChange={(event) => setRecipientAccount(event.target.value)}
                    placeholder={activeProvider.kind === "mobile" ? "0781234567 or +250781234567" : "0012345678"}
                    className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-xs font-medium text-gray-900 outline-none transition focus:border-gray-900"
                  />
                </div>
                <p className="mt-1 text-[11px] text-gray-500">{activeProvider.hint}</p>
              </div>

              <div>
                <label htmlFor="withdrawal-amount" className="block text-xs font-semibold text-gray-700">
                  Amount to Send (RWF)
                </label>
                <input
                  id="withdrawal-amount"
                  type="number"
                  min={limits.min_amount}
                  max={limits.max_amount}
                  step={1}
                  value={amountInput}
                  onChange={(event) => setAmountInput(event.target.value)}
                  placeholder="5000"
                  className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs font-semibold tabular-nums text-gray-900 outline-none transition focus:border-gray-900"
                />
                <p className="mt-1 text-[11px] text-gray-500">
                  Whole RWF from {formatRwf(limits.min_amount)} to {formatRwf(limits.max_amount)}
                </p>
              </div>

              <div>
                <label htmlFor="withdrawal-notes" className="block text-xs font-semibold text-gray-700">
                  Internal Note <span className="font-normal text-gray-400">(optional)</span>
                </label>
                <input
                  id="withdrawal-notes"
                  type="text"
                  maxLength={500}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="e.g. Salon supplies payout or weekly transfer"
                  className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs text-gray-900 outline-none transition focus:border-gray-900"
                />
              </div>

              <div className="space-y-1.5 rounded-xl border border-gray-200 bg-gray-50 p-3.5 text-xs">
                <div className="flex items-center justify-between text-gray-600">
                  <span>Recipient receives</span>
                  <span className="font-semibold tabular-nums text-gray-900">
                    {parsedAmount > 0 ? formatRwf(parsedAmount) : "0 RWF"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-gray-600">
                  <span>Fixed company fee</span>
                  <span className="font-semibold tabular-nums text-gray-900">
                    {balanceData ? formatRwf(currentFee) : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-gray-200 pt-2 font-bold text-gray-900">
                  <span>Total deducted from wallet</span>
                  <span className={`tabular-nums ${exceedsBalance ? "text-rose-600" : "text-gray-900"}`}>
                    {totalDeducted > 0 ? formatRwf(totalDeducted) : "—"}
                  </span>
                </div>
              </div>

              {formError && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <Warning size={16} className="mt-0.5 shrink-0 text-rose-600" />
                  <span>{formError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !configured}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 py-3 text-xs font-semibold text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PaperPlaneTilt size={15} />
                {configured ? "Review & Confirm Withdrawal" : "Waiting for Company Keys"}
              </button>
            </form>
          </section>

          {/* Withdrawal History */}
          <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xs xl:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-3 sm:px-5">
              <div>
                <h2 className="text-sm font-bold text-gray-900">Withdrawal History</h2>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  {listLoading ? "Loading payouts…" : `${meta.total} ${meta.total === 1 ? "payout" : "payouts"} recorded`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 outline-none"
                >
                  <option value="ALL">All statuses</option>
                  <option value="INITIATED">Initiated</option>
                  <option value="PENDING">Pending</option>
                  <option value="WAITING_FOR_SETTLEMENT">Waiting for settlement</option>
                  <option value="UNCERTAIN">Uncertain (Retry)</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="FAILED">Failed (Refunded)</option>
                  <option value="REJECTED">Rejected</option>
                </select>
                <button
                  type="button"
                  onClick={() => void fetchWithdrawals()}
                  disabled={listLoading}
                  aria-label="Refresh withdrawals"
                  className="rounded-lg border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                >
                  <ArrowsClockwise size={15} className={listLoading ? "animate-spin" : ""} />
                </button>
              </div>
            </div>

            {listError ? (
              <div role="alert" className="m-4 flex flex-col items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-5 py-8 text-center">
                <Warning size={26} className="text-rose-500" />
                <p className="text-xs font-medium text-rose-800">{listError}</p>
                <button
                  type="button"
                  onClick={() => void fetchWithdrawals()}
                  className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800"
                >
                  Try again
                </button>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[660px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 bg-gray-50/80 text-[10px] font-bold uppercase tracking-wider text-gray-600">
                        <th className="px-4 py-3">Recipient</th>
                        <th className="px-4 py-3">Amount / Fee</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Reference</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {listLoading ? (
                        Array.from({ length: 4 }).map((_, index) => (
                          <tr key={index} className="animate-pulse">
                            <td colSpan={5} className="px-4 py-4">
                              <div className="h-5 rounded bg-gray-100" />
                            </td>
                          </tr>
                        ))
                      ) : withdrawals.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-5 py-14 text-center">
                            <Wallet size={36} className="mx-auto mb-3 text-gray-300" />
                            <h3 className="text-sm font-semibold text-gray-800">No withdrawals yet</h3>
                            <p className="mt-1 text-xs text-gray-500">
                              Submitted company wallet payouts and their final webhook status will appear here.
                            </p>
                          </td>
                        </tr>
                      ) : (
                        withdrawals.map((item) => (
                          <tr key={item.id} className="transition-colors hover:bg-gray-50/70">
                            <td className="px-4 py-3.5">
                              <div className="flex items-center gap-2">
                                <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-700">
                                  {item.destination_provider}
                                </span>
                                <span className="font-mono font-semibold text-gray-900">
                                  {item.recipient_account}
                                </span>
                              </div>
                              <p className="mt-1 text-[10px] text-gray-400">
                                {formatDate(item.created_at)}
                                {item.notes ? ` · ${item.notes}` : ""}
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              <p className="font-semibold tabular-nums text-gray-900">{formatRwf(item.amount)}</p>
                              <p className="mt-0.5 text-[10px] tabular-nums text-gray-500">
                                Fee: {formatRwf(item.fee_amount)}
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ring-1 ring-inset ${statusPillClass(item.status)}`}
                              >
                                {item.status === "COMPLETED" && <CheckCircle size={12} />}
                                {(item.status === "FAILED" || item.status === "REJECTED") && <XCircle size={12} />}
                                {(item.status === "PENDING" || item.status === "UNCERTAIN") && <Clock size={12} />}
                                {item.status.replace(/_/g, " ")}
                              </span>
                            </td>
                            <td className="px-4 py-3.5">
                              <p className="font-mono text-[11px] font-medium text-gray-800">
                                {item.disbursement_ref || "Awaiting ref"}
                              </p>
                              <button
                                type="button"
                                onClick={() => void copyText(item.request_id, "Request ID")}
                                className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-gray-400 hover:text-gray-700"
                                title={item.request_id}
                              >
                                <Copy size={11} />
                                {item.request_id.slice(0, 8)}…
                              </button>
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {item.can_retry && (
                                  <button
                                    type="button"
                                    disabled={retryingId === item.id}
                                    onClick={() => void handleRetryUncertain(item)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[10px] font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
                                  >
                                    <ArrowsClockwise size={12} className={retryingId === item.id ? "animate-spin" : ""} />
                                    Retry Same ID
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedRecord(item)}
                                  className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-gray-700 transition hover:bg-gray-50"
                                >
                                  Details
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {!listLoading && meta.total > 0 && (
                  <div className="flex flex-col gap-3 border-t border-gray-100 bg-gray-50/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <p className="text-[11px] text-gray-500">
                      Showing <span className="font-semibold text-gray-700">{firstResult}&ndash;{lastResult}</span> of{" "}
                      <span className="font-semibold text-gray-700">{meta.total}</span>
                    </p>
                    <div className="flex items-center justify-between gap-2 sm:justify-end">
                      <button
                        type="button"
                        onClick={() => setPage((current) => Math.max(1, current - 1))}
                        disabled={page <= 1}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                      >
                        <CaretLeft size={13} />
                        Previous
                      </button>
                      <span className="px-1 text-[11px] tabular-nums text-gray-500">
                        Page {page} of {meta.last_page}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPage((current) => Math.min(meta.last_page, current + 1))}
                        disabled={page >= meta.last_page}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                      >
                        Next
                        <CaretRight size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      {/* Confirm Payout Modal */}
      {confirmOpen && balanceData && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onMouseDown={(event) => {
            if (!submitting && event.target === event.currentTarget) setConfirmOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-withdrawal-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <h2 id="confirm-withdrawal-title" className="text-sm font-bold text-gray-900">
                Confirm Company Withdrawal
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                aria-label="Close confirmation"
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs">
              <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-3.5">
                <div className="flex justify-between">
                  <span className="text-gray-500">Provider</span>
                  <span className="font-semibold text-gray-900">{activeProvider.label}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Recipient account</span>
                  <span className="font-mono font-bold text-gray-900">
                    {activeProvider.kind === "mobile" ? recipientAccount.replace(/\s+/g, "") : recipientAccount.trim()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Recipient gets</span>
                  <span className="font-semibold tabular-nums text-gray-900">{formatRwf(parsedAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Fixed fee</span>
                  <span className="font-semibold tabular-nums text-gray-900">{formatRwf(balanceData.disbursementFeeAmount)}</span>
                </div>
                <div className="flex justify-between border-t border-gray-200 pt-2 font-bold text-gray-900">
                  <span>Total wallet debit</span>
                  <span className="tabular-nums">{formatRwf(totalDeducted)}</span>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-gray-500">
                WeFlexy verifies the recipient account name before debiting your company wallet. Request ID:{" "}
                <span className="font-mono text-gray-700">{draftRequestId}</span>
              </p>
            </div>

            <div className="flex justify-end gap-2 border-t border-gray-100 bg-gray-50/70 px-5 py-3.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmSubmit()}
                className="inline-flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
              >
                {submitting && <ArrowsClockwise size={14} className="animate-spin" />}
                {submitting ? "Sending…" : "Send Withdrawal"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Details Modal */}
      {selectedRecord && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedRecord(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="withdrawal-detail-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <h2 id="withdrawal-detail-title" className="text-sm font-bold text-gray-900">
                  Withdrawal #{selectedRecord.id}
                </h2>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  {selectedRecord.destination_provider} &middot; {selectedRecord.recipient_account}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                aria-label="Close details"
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3.5">
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Status</p>
                  <p className="mt-1 font-semibold text-gray-900">{selectedRecord.status}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Total Deducted</p>
                  <p className="mt-1 font-semibold tabular-nums text-gray-900">
                    {formatRwf(selectedRecord.total_deducted)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Disbursement Ref</p>
                  <p className="mt-1 break-all font-mono text-[11px] text-gray-800">
                    {selectedRecord.disbursement_ref || "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Disbursement ID</p>
                  <p className="mt-1 font-mono text-[11px] text-gray-800">
                    {selectedRecord.disbursement_id ?? "—"}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[10px] font-bold uppercase text-gray-400">Request ID (UUID)</p>
                  <p className="mt-1 break-all font-mono text-[11px] text-gray-800">
                    {selectedRecord.request_id}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Initiated By</p>
                  <p className="mt-1 text-gray-800">
                    {selectedRecord.initiated_by?.name || "Admin"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Settled At</p>
                  <p className="mt-1 text-gray-800">{formatDate(selectedRecord.settled_at)}</p>
                </div>
              </div>

              {selectedRecord.last_error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800">
                  <p className="text-[10px] font-bold uppercase text-rose-600">Gateway Note</p>
                  <p className="mt-1">{selectedRecord.last_error}</p>
                </div>
              )}
            </div>

            <div className="flex justify-end border-t border-gray-100 bg-gray-50/70 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
