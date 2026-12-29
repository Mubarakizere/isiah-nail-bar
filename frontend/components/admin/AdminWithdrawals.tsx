"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowsClockwise,
  Bank,
  CaretLeft,
  CaretRight,
  CheckCircle,
  Clock,
  Copy,
  DeviceMobile,
  Eye,
  EyeSlash,
  LockSimple,
  MagnifyingGlass,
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

const QUICK_AMOUNTS = [10_000, 25_000, 50_000, 100_000];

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

function maskAccount(account: string): string {
  const clean = account.trim();
  if (clean.length <= 4) return "••••";
  return `•••• ${clean.slice(-4)}`;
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

function formatStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case "WAITING_FOR_SETTLEMENT":
      return "Settling";
    case "UNCERTAIN":
      return "Retry Needed";
    default:
      return status.replace(/_/g, " ");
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

  const [balanceData, setBalanceData] = useState<WalletBalanceData | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [hideBalance, setHideBalance] = useState(false);

  const [providers, setProviders] = useState<ProviderOption[]>(DEFAULT_PROVIDERS);
  const [limits, setLimits] = useState({ min_amount: 500, max_amount: 10_000_000, currency: "RWF" });
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [meta, setMeta] = useState(EMPTY_META);
  const [stats, setStats] = useState<WithdrawalsStats>(EMPTY_STATS);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [channel, setChannel] = useState<"mobile" | "bank">("mobile");
  const [destinationProvider, setDestinationProvider] = useState("MTN");
  const [recipientAccount, setRecipientAccount] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const [draftRequestId, setDraftRequestId] = useState<string>(() => generateRequestId());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<WithdrawalRecord | null>(null);
  const [revealDetailAccount, setRevealDetailAccount] = useState(false);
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
      if (Array.isArray(result.providers) && result.providers.length > 0) {
        setProviders(result.providers);
      }
      if (result.limits) setLimits(result.limits);
      setWithdrawals(Array.isArray(result.data) ? result.data : []);
      setMeta(result.meta || EMPTY_META);
      setStats(result.stats || EMPTY_STATS);
    } catch (error) {
      if (signal?.aborted) return;
      setListError(error instanceof Error ? error.message : "Could not load withdrawal history.");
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

  useEffect(() => {
    if (!confirmOpen && !selectedRecord) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmOpen && !submitting) {
        setConfirmOpen(false);
        setConfirmChecked(false);
      } else if (selectedRecord) {
        setSelectedRecord(null);
        setRevealDetailAccount(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [confirmOpen, selectedRecord, submitting]);

  const mobileProviders = useMemo(() => providers.filter((p) => p.kind === "mobile"), [providers]);
  const bankProviders = useMemo(() => providers.filter((p) => p.kind === "bank"), [providers]);

  const activeProvider = useMemo(
    () => providers.find((item) => item.code === destinationProvider) ?? providers[0],
    [providers, destinationProvider],
  );

  const switchChannel = (nextChannel: "mobile" | "bank") => {
    setChannel(nextChannel);
    setFormError(null);
    const list = nextChannel === "mobile" ? mobileProviders : bankProviders;
    if (list.length > 0 && !list.some((item) => item.code === destinationProvider)) {
      setDestinationProvider(list[0].code);
      setRecipientAccount("");
    }
  };

  const parsedAmount = useMemo(() => {
    if (!amountInput.trim()) return 0;
    const numeric = Number(amountInput);
    return Number.isInteger(numeric) ? numeric : NaN;
  }, [amountInput]);

  const currentFee = balanceData?.disbursementFeeAmount ?? 0;
  const maxWithdrawable = balanceData ? Math.max(0, Math.min(limits.max_amount, balanceData.balance - currentFee)) : 0;
  const totalDeducted = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount + currentFee : 0;
  const exceedsBalance = balanceData !== null && totalDeducted > balanceData.balance;

  const visibleWithdrawals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return withdrawals;
    return withdrawals.filter((item) =>
      [
        item.destination_provider,
        item.disbursement_ref ?? "",
        item.notes ?? "",
        item.recipient_account.slice(-4),
        item.status,
      ].some((field) => field.toLowerCase().includes(q)),
    );
  }, [withdrawals, searchQuery]);

  const validateBeforeConfirm = (): string | null => {
    if (!configured) {
      return "Payout transfers are not active yet. Please contact your system administrator.";
    }
    if (!balanceData) {
      return "Refresh the wallet balance before submitting a withdrawal.";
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
    setConfirmChecked(false);
    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (!balanceData || !confirmChecked) return;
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
      setConfirmChecked(false);

      if (response.status === 202 || result.uncertain) {
        setFormError(
          result.message || "Confirmation delayed. Use 'Retry' in the history list instead of sending a new payout.",
        );
        setDraftRequestId(generateRequestId());
      } else {
        showToast(result.message || "Withdrawal queued successfully.");
        setRecipientAccount("");
        setAmountInput("");
        setNotes("");
        setDraftRequestId(generateRequestId());
      }

      window.dispatchEvent(new Event("admin-sidebar-refresh"));
      void Promise.all([fetchBalance(), fetchWithdrawals()]);
    } catch (error) {
      setConfirmOpen(false);
      setConfirmChecked(false);
      setFormError(error instanceof Error ? error.message : "Withdrawal could not be submitted.");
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
        setFormError(result.message || "Still awaiting confirmation. Please try retrying shortly.");
      } else {
        showToast(result.message || "Withdrawal queued successfully.");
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

  const openDetails = (record: WithdrawalRecord) => {
    setRevealDetailAccount(false);
    setSelectedRecord(record);
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied.`);
    } catch {
      showToast(`Could not copy ${label}.`);
    }
  };

  const cleanRecipientForConfirm = activeProvider.kind === "mobile"
    ? recipientAccount.replace(/\s+/g, "")
    : recipientAccount.trim();

  const firstResult = meta.total === 0 ? 0 : (meta.current_page - 1) * meta.per_page + 1;
  const lastResult = Math.min(meta.current_page * meta.per_page, meta.total);

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-gray-50 pb-16">
      <AdminHeader
        title="Wallet & Withdrawals"
        subtitle="Manage company wallet balance and secure payouts"
      />

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[100] flex max-w-[calc(100vw-2.5rem)] items-center gap-2 rounded-xl bg-[#121114] px-4 py-3 text-xs font-semibold text-white shadow-xl ring-1 ring-white/10"
        >
          <CheckCircle size={15} weight="fill" className="shrink-0 text-[#E2C285]" />
          <span>{toast}</span>
        </div>
      )}

      <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
        {/* Top Hero Wallet Summary & KPIs */}
        <section className="grid gap-4 lg:grid-cols-12">
          {/* Primary Obsidian-Gold Balance Card */}
          <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#B8975A]/25 bg-[#121114] p-5 text-white shadow-lg lg:col-span-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#B8975A]/20 blur-3xl"
            />
            <div className="relative flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D8BC87]">
                    Company Wallet
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      configured
                        ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/25"
                        : "bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-400/25"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${configured ? "bg-emerald-400" : "bg-amber-400"}`} />
                    {configured ? "Active" : "Setup Pending"}
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2.5">
                  <p className="text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">
                    {balanceLoading
                      ? "Loading…"
                      : !configured
                        ? "Unavailable"
                        : hideBalance
                          ? "•••••••• RWF"
                          : balanceData
                            ? formatRwf(balanceData.balance)
                            : "Unavailable"}
                  </p>
                  {balanceData && (
                    <button
                      type="button"
                      onClick={() => setHideBalance((hidden) => !hidden)}
                      aria-label={hideBalance ? "Show balance" : "Hide balance"}
                      title={hideBalance ? "Show balance" : "Hide balance"}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/10 hover:text-white"
                    >
                      {hideBalance ? <Eye size={16} /> : <EyeSlash size={16} />}
                    </button>
                  )}
                </div>
                {balanceError && configured && (
                  <p className="mt-1.5 text-[11px] text-rose-300">{balanceError}</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => void fetchBalance()}
                disabled={balanceLoading}
                title="Refresh balance"
                aria-label="Refresh wallet balance"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-zinc-200 transition hover:bg-white/[0.12] disabled:opacity-50"
              >
                <ArrowsClockwise size={17} className={balanceLoading ? "animate-spin" : ""} />
              </button>
            </div>

            <div className="relative mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5 text-[11px] text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <LockSimple size={13} className="text-[#D8BC87]" />
                Encrypted &amp; admin-protected payouts
              </span>
              <span className="tabular-nums text-zinc-300">
                {balanceData ? `Max: ${formatRwf(maxWithdrawable)}` : `${limits.currency} Wallet`}
              </span>
            </div>
          </div>

          {/* Secondary Metric Cards */}
          <div className="grid gap-3 sm:grid-cols-3 lg:col-span-7">
            <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Fixed Fee</span>
                <span className="rounded-lg bg-gray-100 p-2 text-gray-700">
                  <Wallet size={16} />
                </span>
              </div>
              <div className="mt-3">
                <p className="text-xl font-bold tabular-nums text-gray-900">
                  {balanceLoading ? "—" : balanceData ? formatRwf(balanceData.disbursementFeeAmount) : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">Added on top per transfer</p>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Pending</span>
                <span className="rounded-lg bg-amber-50 p-2 text-amber-700">
                  <Clock size={16} />
                </span>
              </div>
              <div className="mt-3">
                <p className="text-xl font-bold tabular-nums text-gray-900">
                  {listLoading ? "—" : stats.pending + stats.uncertain}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  {listLoading
                    ? ""
                    : stats.uncertain > 0
                      ? `${stats.uncertain} need${stats.uncertain === 1 ? "s" : ""} retry`
                      : `${formatRwf(stats.reserved_amount)} reserved`}
                </p>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Total Paid Out</span>
                <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
                  <CheckCircle size={16} />
                </span>
              </div>
              <div className="mt-3">
                <p className="text-xl font-bold tabular-nums text-gray-900">
                  {listLoading ? "—" : hideBalance ? "••••••" : formatRwf(stats.total_disbursed)}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  {listLoading ? "" : `${stats.completed} completed`}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Clean Status Banner when Payouts Are Not Activated (no key names or internal details exposed) */}
        {!configured && (
          <section className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-950 shadow-2xs">
            <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <ShieldCheck size={17} />
            </span>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-amber-950">Payout service is currently paused</h2>
              <p className="leading-relaxed text-amber-900/90">
                Outgoing transfers have not been activated for this workspace yet. Please contact your system
                administrator to finish connecting the payout account. Existing withdrawal history remains visible
                below.
              </p>
            </div>
          </section>
        )}

        <div className="grid gap-5 xl:grid-cols-12">
          {/* Payout Form */}
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-2xs xl:col-span-5">
            <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-3.5">
              <div>
                <h2 className="text-sm font-bold text-gray-900">Send Payout</h2>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  Transfer funds to mobile money or a Rwanda bank account
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-[10px] font-semibold text-gray-700">
                <LockSimple size={12} className="text-emerald-600" />
                Admin Only
              </span>
            </div>

            <form onSubmit={handleOpenConfirm} className="mt-4 space-y-4">
              {/* Segmented Channel Picker */}
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-gray-700">Transfer Method</span>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-gray-100 p-1">
                  <button
                    type="button"
                    onClick={() => switchChannel("mobile")}
                    className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      channel === "mobile"
                        ? "bg-white text-gray-900 shadow-xs"
                        : "text-gray-500 hover:text-gray-800"
                    }`}
                  >
                    <DeviceMobile size={15} />
                    Mobile Money
                  </button>
                  <button
                    type="button"
                    onClick={() => switchChannel("bank")}
                    className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      channel === "bank"
                        ? "bg-white text-gray-900 shadow-xs"
                        : "text-gray-500 hover:text-gray-800"
                    }`}
                  >
                    <Bank size={15} />
                    Bank Transfer
                  </button>
                </div>
              </div>

              {/* Provider Selector */}
              {channel === "mobile" ? (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-gray-700">Network</span>
                  <div className="grid grid-cols-2 gap-2">
                    {mobileProviders.map((provider) => {
                      const selected = destinationProvider === provider.code;
                      return (
                        <button
                          key={provider.code}
                          type="button"
                          onClick={() => {
                            setDestinationProvider(provider.code);
                            setFormError(null);
                          }}
                          className={`rounded-xl border px-3 py-2.5 text-left transition ${
                            selected
                              ? "border-gray-900 bg-gray-900 text-white shadow-xs"
                              : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50"
                          }`}
                        >
                          <p className="text-xs font-bold">{provider.code}</p>
                          <p className={`mt-0.5 text-[10px] ${selected ? "text-zinc-300" : "text-gray-500"}`}>
                            {provider.code === "MTN" ? "078 / 079" : "072 / 073"}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="withdrawal-bank" className="block text-xs font-semibold text-gray-700">
                    Destination Bank
                  </label>
                  <select
                    id="withdrawal-bank"
                    value={destinationProvider}
                    onChange={(event) => {
                      setDestinationProvider(event.target.value);
                      setFormError(null);
                    }}
                    className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs font-medium text-gray-900 outline-none transition focus:border-gray-900"
                  >
                    {bankProviders.map((provider) => (
                      <option key={provider.code} value={provider.code}>
                        {provider.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Recipient Account */}
              <div>
                <label htmlFor="withdrawal-account" className="block text-xs font-semibold text-gray-700">
                  {activeProvider.kind === "mobile" ? "Recipient Phone Number" : "Bank Account Number"}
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
                    spellCheck={false}
                    value={recipientAccount}
                    onChange={(event) => setRecipientAccount(event.target.value)}
                    placeholder={activeProvider.kind === "mobile" ? "0781234567" : "0012345678"}
                    className="w-full rounded-xl border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm font-medium text-gray-900 outline-none transition focus:border-gray-900 sm:text-xs"
                  />
                </div>
                <p className="mt-1 text-[11px] text-gray-500">{activeProvider.hint}</p>
              </div>

              {/* Amount + Quick Presets */}
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="withdrawal-amount" className="block text-xs font-semibold text-gray-700">
                    Amount (RWF)
                  </label>
                  {balanceData && maxWithdrawable >= limits.min_amount && (
                    <button
                      type="button"
                      onClick={() => setAmountInput(String(maxWithdrawable))}
                      className="text-[11px] font-semibold text-[#9A7B4C] hover:underline"
                    >
                      Use max
                    </button>
                  )}
                </div>
                <input
                  id="withdrawal-amount"
                  type="number"
                  min={limits.min_amount}
                  max={limits.max_amount}
                  step={1}
                  value={amountInput}
                  onChange={(event) => setAmountInput(event.target.value)}
                  placeholder="Enter amount in RWF"
                  className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm font-semibold tabular-nums text-gray-900 outline-none transition focus:border-gray-900 sm:text-xs"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {QUICK_AMOUNTS.map((preset) => {
                    const disabled = balanceData !== null && preset > maxWithdrawable;
                    const selected = parsedAmount === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        disabled={disabled}
                        onClick={() => setAmountInput(String(preset))}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition disabled:cursor-not-allowed disabled:opacity-40 ${
                          selected
                            ? "border-gray-900 bg-gray-900 text-white"
                            : "border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100"
                        }`}
                      >
                        {new Intl.NumberFormat("en-RW").format(preset)}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-gray-500">
                  Limits: {formatRwf(limits.min_amount)} – {formatRwf(limits.max_amount)}
                </p>
              </div>

              {/* Internal Note */}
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
                  placeholder="e.g. Salon supplies or weekly payout"
                  className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-gray-900 sm:text-xs"
                />
              </div>

              {/* Summary Breakdown */}
              <div className="space-y-1.5 rounded-xl border border-gray-200 bg-gray-50/90 p-3.5 text-xs">
                <div className="flex items-center justify-between text-gray-600">
                  <span>Recipient receives</span>
                  <span className="font-semibold tabular-nums text-gray-900">
                    {parsedAmount > 0 ? formatRwf(parsedAmount) : "0 RWF"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-gray-600">
                  <span>Transfer fee</span>
                  <span className="font-semibold tabular-nums text-gray-900">
                    {balanceData ? formatRwf(currentFee) : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-gray-200 pt-2 font-bold text-gray-900">
                  <span>Total wallet debit</span>
                  <span className={`tabular-nums ${exceedsBalance ? "text-rose-600" : "text-gray-900"}`}>
                    {totalDeducted > 0 ? formatRwf(totalDeducted) : "—"}
                  </span>
                </div>
                {exceedsBalance && (
                  <p className="pt-1 text-[11px] font-medium text-rose-600">
                    Exceeds available wallet balance.
                  </p>
                )}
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
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#121114] px-4 py-3 text-xs font-semibold text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PaperPlaneTilt size={15} />
                {configured ? "Review & Confirm Payout" : "Payouts Not Yet Activated"}
              </button>
            </form>
          </section>

          {/* Withdrawal History */}
          <section className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xs xl:col-span-7">
            <div className="space-y-3 border-b border-gray-100 px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-gray-900">Payout History</h2>
                  <p className="mt-0.5 text-[11px] text-gray-500">
                    {listLoading ? "Loading payouts…" : `${meta.total} ${meta.total === 1 ? "payout" : "payouts"} recorded`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchWithdrawals()}
                  disabled={listLoading}
                  aria-label="Refresh withdrawals"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                >
                  <ArrowsClockwise size={15} className={listLoading ? "animate-spin" : ""} />
                </button>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <MagnifyingGlass size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search reference, provider, or note…"
                    aria-label="Search payout history"
                    className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50/70 pl-8 pr-3 text-xs text-gray-900 placeholder:text-gray-400 outline-none transition focus:border-gray-900 focus:bg-white"
                  />
                </div>
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 outline-none focus:border-gray-900"
                >
                  <option value="ALL">All statuses</option>
                  <option value="INITIATED">Initiated</option>
                  <option value="PENDING">Pending</option>
                  <option value="WAITING_FOR_SETTLEMENT">Settling</option>
                  <option value="UNCERTAIN">Retry needed</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="FAILED">Failed (Refunded)</option>
                  <option value="REJECTED">Rejected</option>
                </select>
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
            ) : listLoading ? (
              <div className="space-y-2.5 p-4">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="h-14 animate-pulse rounded-xl bg-gray-100" />
                ))}
              </div>
            ) : visibleWithdrawals.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-5 py-14 text-center">
                <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-100 text-gray-400">
                  <Wallet size={24} />
                </span>
                <h3 className="text-sm font-semibold text-gray-800">
                  {searchQuery.trim() ? "No matching payouts" : "No withdrawals yet"}
                </h3>
                <p className="mt-1 max-w-xs text-xs text-gray-500">
                  {searchQuery.trim()
                    ? "Try clearing your search or switching the status filter."
                    : "Completed and pending company wallet payouts will appear here with full audit details."}
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Card List */}
                <div className="divide-y divide-gray-100 md:hidden">
                  {visibleWithdrawals.map((item) => (
                    <article key={item.id} className="space-y-2.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-700">
                              {item.destination_provider}
                            </span>
                            <span className="font-semibold tabular-nums text-gray-900 text-xs">
                              {maskAccount(item.recipient_account)}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-gray-400">{formatDate(item.created_at)}</p>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ring-1 ring-inset ${statusPillClass(item.status)}`}
                        >
                          {item.status === "COMPLETED" && <CheckCircle size={11} />}
                          {(item.status === "FAILED" || item.status === "REJECTED") && <XCircle size={11} />}
                          {(item.status === "PENDING" || item.status === "UNCERTAIN" || item.status === "WAITING_FOR_SETTLEMENT") && <Clock size={11} />}
                          {formatStatusLabel(item.status)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <div>
                          <p className="font-bold tabular-nums text-gray-900">{formatRwf(item.amount)}</p>
                          <p className="text-[10px] tabular-nums text-gray-500">Fee: {formatRwf(item.fee_amount)}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {item.can_retry && (
                            <button
                              type="button"
                              disabled={retryingId === item.id}
                              onClick={() => void handleRetryUncertain(item)}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[10px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                            >
                              <ArrowsClockwise size={11} className={retryingId === item.id ? "animate-spin" : ""} />
                              Retry
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openDetails(item)}
                            className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                          >
                            Details
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[600px] text-left text-xs">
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
                      {visibleWithdrawals.map((item) => (
                        <tr key={item.id} className="transition-colors hover:bg-gray-50/70">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-700">
                                {item.destination_provider}
                              </span>
                              <span className="font-semibold tabular-nums text-gray-900">
                                {maskAccount(item.recipient_account)}
                              </span>
                            </div>
                            <p className="mt-1 max-w-[200px] truncate text-[10px] text-gray-400">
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
                              {(item.status === "PENDING" || item.status === "UNCERTAIN" || item.status === "WAITING_FOR_SETTLEMENT") && <Clock size={12} />}
                              {formatStatusLabel(item.status)}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="text-[11px] font-medium tabular-nums text-gray-800">
                              {item.disbursement_ref || "Awaiting ref"}
                            </p>
                            <p className="mt-0.5 text-[10px] text-gray-400">
                              {item.created_ago || "—"}
                            </p>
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
                                  Retry
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openDetails(item)}
                                className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-gray-700 transition hover:bg-gray-50"
                              >
                                Details
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {meta.total > 0 && (
                  <div className="mt-auto flex flex-col gap-3 border-t border-gray-100 bg-gray-50/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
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
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onMouseDown={(event) => {
            if (!submitting && event.target === event.currentTarget) {
              setConfirmOpen(false);
              setConfirmChecked(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-withdrawal-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#121114] text-[#E2C285]">
                  <ShieldCheck size={17} />
                </span>
                <h2 id="confirm-withdrawal-title" className="text-sm font-bold text-gray-900">
                  Confirm Payout
                </h2>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setConfirmOpen(false);
                  setConfirmChecked(false);
                }}
                aria-label="Close confirmation"
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4 p-5 text-xs">
              <div className="space-y-2.5 rounded-xl border border-gray-200 bg-gray-50 p-4">
                <div className="flex justify-between gap-3">
                  <span className="text-gray-500">Destination</span>
                  <span className="text-right font-semibold text-gray-900">{activeProvider.label}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-gray-500">Account</span>
                  <span className="font-bold tabular-nums text-gray-900">{cleanRecipientForConfirm}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-gray-500">Recipient receives</span>
                  <span className="font-semibold tabular-nums text-gray-900">{formatRwf(parsedAmount)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-gray-500">Transfer fee</span>
                  <span className="font-semibold tabular-nums text-gray-900">
                    {formatRwf(balanceData.disbursementFeeAmount)}
                  </span>
                </div>
                <div className="flex justify-between gap-3 border-t border-gray-200 pt-2.5 text-sm font-bold text-gray-900">
                  <span>Total debit</span>
                  <span className="tabular-nums">{formatRwf(totalDeducted)}</span>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-gray-200 bg-white p-3 transition hover:bg-gray-50">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(event) => setConfirmChecked(event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 accent-[#121114]"
                />
                <span className="text-[11px] leading-relaxed text-gray-700">
                  I have double-checked the recipient account and amount. I understand payouts are processed immediately.
                </span>
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-gray-100 bg-gray-50/70 px-5 py-3.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setConfirmOpen(false);
                  setConfirmChecked(false);
                }}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting || !confirmChecked}
                onClick={() => void handleConfirmSubmit()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#121114] px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting && <ArrowsClockwise size={14} className="animate-spin" />}
                {submitting ? "Sending…" : "Confirm & Send"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Details Modal */}
      {selectedRecord && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedRecord(null);
              setRevealDetailAccount(false);
            }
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
                  Payout #{selectedRecord.id}
                </h2>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  {selectedRecord.destination_provider} &middot; {formatDate(selectedRecord.created_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedRecord(null);
                  setRevealDetailAccount(false);
                }}
                aria-label="Close details"
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Status</p>
                  <span
                    className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ring-1 ring-inset ${statusPillClass(selectedRecord.status)}`}
                  >
                    {formatStatusLabel(selectedRecord.status)}
                  </span>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Total Deducted</p>
                  <p className="mt-1 font-bold tabular-nums text-gray-900">
                    {formatRwf(selectedRecord.total_deducted)}
                  </p>
                </div>
                <div className="col-span-2 flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase text-gray-400">Recipient Account</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-gray-900">
                      {revealDetailAccount ? selectedRecord.recipient_account : maskAccount(selectedRecord.recipient_account)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setRevealDetailAccount((show) => !show)}
                      aria-label={revealDetailAccount ? "Hide account number" : "Show account number"}
                      className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                    >
                      {revealDetailAccount ? <EyeSlash size={15} /> : <Eye size={15} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText(selectedRecord.recipient_account, "Account number")}
                      aria-label="Copy account number"
                      className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                    >
                      <Copy size={15} />
                    </button>
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Reference</p>
                  <p className="mt-1 break-all font-medium tabular-nums text-gray-800">
                    {selectedRecord.disbursement_ref || "Awaiting reference"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Settled At</p>
                  <p className="mt-1 text-gray-800">{formatDate(selectedRecord.settled_at)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Initiated By</p>
                  <p className="mt-1 text-gray-800">{selectedRecord.initiated_by?.name || "Admin"}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-gray-400">Last Attempt</p>
                  <p className="mt-1 text-gray-800">{formatDate(selectedRecord.last_attempted_at)}</p>
                </div>
                {selectedRecord.notes && (
                  <div className="col-span-2">
                    <p className="text-[10px] font-bold uppercase text-gray-400">Note</p>
                    <p className="mt-1 text-gray-700">{selectedRecord.notes}</p>
                  </div>
                )}
              </div>

              {selectedRecord.last_error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800">
                  <p className="text-[10px] font-bold uppercase text-rose-600">Status Note</p>
                  <p className="mt-1 leading-relaxed">{selectedRecord.last_error}</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50/70 px-5 py-3.5">
              {selectedRecord.disbursement_ref ? (
                <button
                  type="button"
                  onClick={() => void copyText(selectedRecord.disbursement_ref ?? "", "Reference")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  <Copy size={14} />
                  Copy reference
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void copyText(selectedRecord.request_id, "Tracking ID")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  <Copy size={14} />
                  Copy tracking ID
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedRecord(null);
                  setRevealDetailAccount(false);
                }}
                className="rounded-lg bg-[#121114] px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800"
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
