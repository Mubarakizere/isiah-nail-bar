"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  ArrowsClockwise,
  CalendarCheck,
  Car,
  ChartLineUp,
  CreditCard,
  DeviceMobile,
  DownloadSimple,
  FilePdf,
  HandCoins,
  House,
  MapPin,
  Money,
  Printer,
  Scissors,
  WarningCircle,
} from "@phosphor-icons/react";
import AdminHeader from "./AdminHeader";
import { AdminReportsData, DailyReportPoint } from "@/types";

const GATE_FEE_RATE = 5;

function toLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatRwf(value: number): string {
  return `${Math.round(value).toLocaleString("en-RW")} RWF`;
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("token");
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export default function AdminReports() {
  const [data, setData] = useState<AdminReportsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"summary" | "commissions" | "locations">("summary");
  const [preset, setPreset] = useState<string>("this_month");
  const [from, setFrom] = useState<string>(() => {
    const d = new Date();
    return toLocalDate(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [to, setTo] = useState<string>(() => {
    const d = new Date();
    return toLocalDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  });
  const [providerId, setProviderId] = useState<string>("all");
  const [paymentMethod, setPaymentMethod] = useState<string>("all");
  const [selectedDay, setSelectedDay] = useState<DailyReportPoint | null>(null);
  const [commissionRate, setCommissionRate] = useState<number>(40);

  const handlePresetChange = (next: string) => {
    setPreset(next);
    if (next === "custom") return;

    const now = new Date();
    if (next === "today") {
      const today = toLocalDate(now);
      setFrom(today);
      setTo(today);
    } else if (next === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const val = toLocalDate(y);
      setFrom(val);
      setTo(val);
    } else if (next === "7days") {
      const past = new Date(now);
      past.setDate(past.getDate() - 6);
      setFrom(toLocalDate(past));
      setTo(toLocalDate(now));
    } else if (next === "this_month") {
      setFrom(toLocalDate(new Date(now.getFullYear(), now.getMonth(), 1)));
      setTo(toLocalDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
    } else if (next === "last_month") {
      setFrom(toLocalDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setTo(toLocalDate(new Date(now.getFullYear(), now.getMonth(), 0)));
    } else if (next === "this_year") {
      setFrom(toLocalDate(new Date(now.getFullYear(), 0, 1)));
      setTo(toLocalDate(new Date(now.getFullYear(), 11, 31)));
    }
  };

  const fetchReports = useCallback(async () => {
    if (from && to && from > to) {
      setError("Start date cannot be after end date.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (from) params.append("from", from);
      if (to) params.append("to", to);
      if (providerId !== "all") params.append("provider_id", providerId);
      if (paymentMethod !== "all") params.append("payment_method", paymentMethod);

      const res = await fetch(`/api/v1/admin/reports?${params.toString()}`, {
        headers: authHeaders(),
        credentials: "same-origin",
        cache: "no-store",
      });
      const json: AdminReportsData = await res.json();
      if (!res.ok || !json.success) {
        throw new Error("Could not load report.");
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load report.");
    } finally {
      setLoading(false);
    }
  }, [from, to, providerId, paymentMethod]);

  useEffect(() => {
    void fetchReports();
  }, [fetchReports]);

  const grossPaid = data?.kpis.total_revenue ?? 0;
  const feeRate = data?.kpis.gateway_fee_rate ?? GATE_FEE_RATE;
  const gateFee = data?.kpis.gateway_fee ?? Math.round((grossPaid * feeRate) / 100);
  const netToReceive = data?.kpis.expected_payout ?? grossPaid - gateFee;
  const successBookingsCount = data?.kpis.paid_bookings_count ?? data?.kpis.total_bookings ?? 0;

  const maxDailyRevenue = useMemo(() => {
    if (!data?.daily_chart?.length) return 1;
    const max = Math.max(...data.daily_chart.map((d) => d.revenue));
    return max > 0 ? max : 1;
  }, [data]);

  const handleExportCSV = () => {
    if (!data?.bookings.length) return;
    const headers = [
      "Ref",
      "Client",
      "Date",
      "Service",
      "Stylist",
      "Method",
      "Gross Paid (RWF)",
      `Gate Fee ${feeRate}% (RWF)`,
      "To Receive (RWF)",
      "Status",
    ];
    const rows = data.bookings.map((b) => {
      const bFee = Math.round((b.total_paid * feeRate) / 100);
      const bNet = b.total_paid - bFee;
      return [
        `"${b.reference}"`,
        `"${b.customer_name}"`,
        b.date,
        `"${b.services.map((s) => s.name).join(", ")}"`,
        `"${b.provider_name}"`,
        b.payment_method || "unpaid",
        Math.round(b.total_paid),
        bFee,
        bNet,
        b.status,
      ];
    });
    rows.push([
      '"TOTAL"',
      '""',
      `"${from} to ${to}"`,
      '""',
      '""',
      '""',
      Math.round(grossPaid),
      Math.round(gateFee),
      Math.round(netToReceive),
      '""',
    ]);

    const csv = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const link = document.createElement("a");
    link.setAttribute("href", encodeURI(csv));
    link.setAttribute("download", `payout_report_${from}_to_${to}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPayrollCSV = () => {
    if (!data?.stylist_performance.length) return;
    const headers = ["Stylist", "Bookings", "Gross (RWF)", `Share (%)`, "Payout (RWF)", "Salon (RWF)"];
    const rows = data.stylist_performance.map((p) => {
      const payout = Math.round((p.revenue * commissionRate) / 100);
      return [`"${p.name}"`, p.count, Math.round(p.revenue), commissionRate, payout, Math.round(p.revenue) - payout];
    });
    const csv = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const link = document.createElement("a");
    link.setAttribute("href", encodeURI(csv));
    link.setAttribute("download", `commissions_${from}_to_${to}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const renderGrowth = (val: number | null | undefined) => {
    if (val === null || val === undefined) return null;
    const up = val >= 0;
    return (
      <span
        className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
          up ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"
        }`}
      >
        {up ? "+" : ""}
        {val}%
      </span>
    );
  };

  const pdfParams = new URLSearchParams({ from, to });
  if (providerId !== "all") pdfParams.set("provider_id", providerId);
  if (paymentMethod !== "all") pdfParams.set("payment_method", paymentMethod);
  const pdfDownloadUrl = `/api/v1/admin/reports/pdf?${pdfParams.toString()}`;

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-gray-50 pb-16">
      <AdminHeader title="Reports" subtitle={data ? `${data.from_formatted} – ${data.to_formatted}` : `${from} – ${to}`} />

      <div className="mx-auto w-full max-w-7xl space-y-4 p-4 sm:p-6">
        {/* Compact Filter Bar */}
        <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-3.5 shadow-2xs sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none">
              {[
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7days", label: "7 Days" },
                { id: "this_month", label: "This Month" },
                { id: "last_month", label: "Last Month" },
                { id: "this_year", label: "This Year" },
                { id: "custom", label: "Custom" },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePresetChange(p.id)}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    preset === p.id
                      ? "bg-[#121114] text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <a
                href={pdfDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700"
              >
                <FilePdf size={14} weight="bold" />
                PDF
              </a>
              <button
                type="button"
                onClick={handleExportCSV}
                disabled={!data?.bookings.length}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-40"
              >
                <DownloadSimple size={14} />
                CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                aria-label="Print report"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 transition hover:bg-gray-50"
              >
                <Printer size={14} />
              </button>
              <button
                type="button"
                onClick={() => void fetchReports()}
                disabled={loading}
                aria-label="Refresh report"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
              >
                <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-gray-100 pt-3 md:grid-cols-4">
            <label className="space-y-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">From</span>
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPreset("custom");
                }}
                className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-xs text-gray-900 outline-none focus:border-gray-900 focus:bg-white"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">To</span>
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPreset("custom");
                }}
                className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-xs text-gray-900 outline-none focus:border-gray-900 focus:bg-white"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">Stylist</span>
              <select
                value={providerId}
                onChange={(e) => setProviderId(e.target.value)}
                className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-xs text-gray-900 outline-none focus:border-gray-900 focus:bg-white"
              >
                <option value="all">All</option>
                {data?.providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-500">Method</span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-xs text-gray-900 outline-none focus:border-gray-900 focus:bg-white"
              >
                <option value="all">All</option>
                <option value="momo">MoMo</option>
                <option value="card">Card</option>
                <option value="cash">Cash</option>
              </select>
            </label>
          </div>
        </section>

        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            <WarningCircle size={16} className="shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Payout Formula Hero: Success Bookings - 5% Gate Fee = To Receive */}
        <section className="grid gap-4 lg:grid-cols-12">
          <div className="relative overflow-hidden rounded-2xl border border-[#B8975A]/25 bg-[#121114] p-5 text-white shadow-lg lg:col-span-7">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-[#B8975A]/20 blur-3xl"
            />
            <div className="relative flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D8BC87]">
                    To Receive (After {feeRate}% Fee)
                  </span>
                  {renderGrowth(data?.comparison?.revenue_growth)}
                </div>
                <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">
                  {loading ? "—" : formatRwf(netToReceive)}
                </p>
              </div>
              <span className="rounded-xl border border-white/10 bg-white/[0.06] p-2.5 text-[#E2C285]">
                <HandCoins size={22} weight="bold" />
              </span>
            </div>

            <div className="relative mt-5 grid grid-cols-3 gap-3 border-t border-white/10 pt-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Success Bookings</p>
                <p className="mt-1 text-sm font-bold tabular-nums text-white sm:text-base">
                  {loading ? "—" : formatRwf(grossPaid)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Gate Fee ({feeRate}%)</p>
                <p className="mt-1 text-sm font-bold tabular-nums text-rose-300 sm:text-base">
                  {loading ? "—" : `-${formatRwf(gateFee)}`}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#D8BC87]">Net Payout</p>
                <p className="mt-1 text-sm font-bold tabular-nums text-[#E8C98E] sm:text-base">
                  {loading ? "—" : formatRwf(netToReceive)}
                </p>
              </div>
            </div>
          </div>

          {/* Compact Breakdown Cards */}
          <div className="grid grid-cols-2 gap-3 lg:col-span-5">
            <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between text-gray-500">
                <span className="text-[10px] font-bold uppercase tracking-wider">Bookings</span>
                <CalendarCheck size={16} className="text-blue-600" />
              </div>
              <div className="mt-3">
                <p className="text-2xl font-bold tabular-nums text-gray-900">
                  {loading ? "—" : successBookingsCount}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500 tabular-nums">
                  Avg {formatRwf(data?.kpis.avg_booking_value ?? 0)}
                </p>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between text-gray-500">
                <span className="text-[10px] font-bold uppercase tracking-wider">Channels</span>
                <DeviceMobile size={16} className="text-purple-600" />
              </div>
              <div className="mt-2 space-y-1 text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-gray-500"><DeviceMobile size={11} />MoMo</span>
                  <span className="font-semibold tabular-nums text-gray-900">{Math.round(data?.kpis.momo_total ?? 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-gray-500"><CreditCard size={11} />Card</span>
                  <span className="font-semibold tabular-nums text-gray-900">{Math.round(data?.kpis.card_total ?? 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-gray-500"><Money size={11} />Cash</span>
                  <span className="font-semibold tabular-nums text-gray-900">{Math.round(data?.kpis.cash_total ?? 0).toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Minimal Tabs */}
        <div className="flex items-center gap-1 border-b border-gray-200">
          {[
            { id: "summary", label: "Summary", icon: ChartLineUp },
            { id: "commissions", label: "Commissions", icon: HandCoins },
            { id: "locations", label: "Locations", icon: House },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-bold transition ${
                  active ? "border-[#121114] text-gray-900" : "border-transparent text-gray-500 hover:text-gray-900"
                }`}
              >
                <Icon size={15} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* SUMMARY TAB */}
        {activeTab === "summary" && (
          <div className="space-y-4">
            {/* Daily Chart */}
            {data?.daily_chart && data.daily_chart.length > 0 && (
              <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-800">Daily Paid</h3>
                  {selectedDay && (
                    <span className="rounded-lg bg-gray-100 px-2.5 py-1 text-[11px] font-medium tabular-nums text-gray-700">
                      {selectedDay.date}: <strong>{formatRwf(selectedDay.revenue)}</strong> ({selectedDay.count})
                    </span>
                  )}
                </div>
                <div className="flex h-36 items-end gap-1 overflow-x-auto scrollbar-none sm:gap-2">
                  {data.daily_chart.map((point) => {
                    const hasRev = point.revenue > 0;
                    const heightPct = Math.max(6, Math.round((point.revenue / maxDailyRevenue) * 100));
                    return (
                      <div
                        key={point.full_date}
                        onMouseEnter={() => setSelectedDay(point)}
                        className="group flex h-full min-w-[18px] max-w-[36px] flex-1 cursor-pointer flex-col items-center justify-end gap-1"
                      >
                        <div className="relative flex h-24 w-full items-end justify-center">
                          <div
                            style={{ height: `${hasRev ? heightPct : 4}%` }}
                            className={`w-full rounded-t-sm transition ${
                              hasRev ? "bg-[#121114] group-hover:bg-[#B8975A]" : "bg-gray-100"
                            }`}
                          />
                        </div>
                        <span className="w-full truncate text-center text-[9px] tabular-nums text-gray-400 group-hover:text-gray-900">
                          {point.date}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Bookings Payout Table / Cards */}
            <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xs">
              <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-800">
                  Bookings ({data?.bookings.length ?? 0})
                </h3>
                <span className="text-[11px] font-semibold tabular-nums text-gray-500">
                  Net: {formatRwf(netToReceive)}
                </span>
              </div>

              {loading ? (
                <div className="space-y-2 p-4">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-10 animate-pulse rounded-lg bg-gray-100" />
                  ))}
                </div>
              ) : !data?.bookings.length ? (
                <p className="px-4 py-12 text-center text-xs text-gray-400">No bookings in this period.</p>
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="divide-y divide-gray-100 md:hidden">
                    {data.bookings.map((b) => {
                      const bFee = Math.round((b.total_paid * feeRate) / 100);
                      const bNet = b.total_paid - bFee;
                      return (
                        <div key={b.id} className="space-y-1.5 p-4 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-gray-900">{b.customer_name}</span>
                            <span className="font-bold tabular-nums text-emerald-700">{formatRwf(bNet)}</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-gray-500">
                            <span>{b.date_formatted} · {b.payment_method || "unpaid"}</span>
                            <span className="tabular-nums">
                              {Math.round(b.total_paid).toLocaleString()} − {bFee.toLocaleString()}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-gray-200 bg-gray-50/70 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                          <th className="px-4 py-2.5">Ref</th>
                          <th className="px-4 py-2.5">Client</th>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">Service</th>
                          <th className="px-4 py-2.5">Method</th>
                          <th className="px-4 py-2.5 text-right">Paid</th>
                          <th className="px-4 py-2.5 text-right">Fee ({feeRate}%)</th>
                          <th className="px-4 py-2.5 text-right">Receive</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {data.bookings.map((b) => {
                          const bFee = Math.round((b.total_paid * feeRate) / 100);
                          const bNet = b.total_paid - bFee;
                          return (
                            <tr key={b.id} className="hover:bg-gray-50/70">
                              <td className="px-4 py-2.5 font-medium tabular-nums text-gray-700">{b.reference}</td>
                              <td className="px-4 py-2.5 font-semibold text-gray-900">{b.customer_name}</td>
                              <td className="px-4 py-2.5 text-gray-600 whitespace-nowrap">{b.date_formatted}</td>
                              <td className="max-w-[180px] truncate px-4 py-2.5 text-gray-600">
                                {b.services.map((s) => s.name).join(", ")}
                              </td>
                              <td className="px-4 py-2.5">
                                <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-gray-600">
                                  {b.payment_method || "unpaid"}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right tabular-nums text-gray-900">
                                {Math.round(b.total_paid).toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right tabular-nums text-rose-600">
                                -{bFee.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right font-bold tabular-nums text-emerald-700">
                                {formatRwf(bNet)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-gray-200 bg-gray-50 font-bold text-gray-900">
                          <td colSpan={5} className="px-4 py-3 text-[11px] uppercase tracking-wider">Total</td>
                          <td className="px-4 py-3 text-right tabular-nums">{Math.round(grossPaid).toLocaleString()}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-rose-600">-{Math.round(gateFee).toLocaleString()}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-emerald-700">{formatRwf(netToReceive)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              )}
            </section>

            {/* Compact Top Services */}
            {data?.top_services && data.top_services.length > 0 && (
              <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs">
                <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-800">
                  <Scissors size={14} />
                  Top Services
                </h3>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {data.top_services.slice(0, 8).map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-gray-100 bg-gray-50/70 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-gray-900">{s.name}</p>
                        <p className="text-[10px] text-gray-500">{s.count}x</p>
                      </div>
                      <span className="shrink-0 font-bold tabular-nums text-gray-800">
                        {Math.round(s.revenue).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* COMMISSIONS TAB */}
        {activeTab === "commissions" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-bold text-gray-700">Share:</span>
                <input
                  type="range"
                  min={10}
                  max={90}
                  step={5}
                  value={commissionRate}
                  onChange={(e) => setCommissionRate(Number(e.target.value))}
                  className="w-36 accent-[#121114] sm:w-48"
                />
                <span className="rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs font-bold tabular-nums text-gray-900">
                  {commissionRate}%
                </span>
                <div className="flex gap-1">
                  {[30, 40, 50, 60].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setCommissionRate(rate)}
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
                        commissionRate === rate ? "bg-[#121114] text-white" : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {rate}%
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportPayrollCSV}
                disabled={!data?.stylist_performance.length}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
              >
                <DownloadSimple size={13} />
                Export CSV
              </button>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-2xs">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50 text-[10px] font-bold uppercase tracking-wider text-gray-600">
                    <th className="px-4 py-3">Stylist</th>
                    <th className="px-4 py-3">Count</th>
                    <th className="px-4 py-3 text-right">Gross</th>
                    <th className="px-4 py-3 text-right">Payout ({commissionRate}%)</th>
                    <th className="px-4 py-3 text-right">Salon ({100 - commissionRate}%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {!data?.stylist_performance.length ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-gray-400">No records.</td>
                    </tr>
                  ) : (
                    data.stylist_performance.map((s) => {
                      const payout = Math.round((s.revenue * commissionRate) / 100);
                      return (
                        <tr key={s.id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 font-semibold text-gray-900">{s.name}</td>
                          <td className="px-4 py-3 tabular-nums text-gray-600">{s.count}</td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-gray-900">
                            {formatRwf(s.revenue)}
                          </td>
                          <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-700">
                            {formatRwf(payout)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-gray-700">
                            {formatRwf(s.revenue - payout)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* LOCATIONS TAB */}
        {activeTab === "locations" && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              { label: "In-Salon", icon: MapPin, stat: data?.location_split.in_salon, tone: "border-gray-200 bg-white text-gray-900" },
              { label: "Home Service", icon: House, stat: data?.location_split.home_service, tone: "border-rose-200 bg-rose-50/60 text-rose-950" },
              { label: "Pickup", icon: Car, stat: data?.location_split.pickup, tone: "border-blue-200 bg-blue-50/60 text-blue-950" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className={`rounded-2xl border p-5 shadow-2xs ${item.tone}`}>
                  <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider opacity-80">
                    <span className="inline-flex items-center gap-1.5">
                      <Icon size={15} />
                      {item.label}
                    </span>
                    <span className="tabular-nums">{item.stat?.percentage ?? 0}%</span>
                  </div>
                  <p className="mt-3 text-2xl font-bold tabular-nums">
                    {formatRwf(item.stat?.revenue ?? 0)}
                  </p>
                  <p className="mt-1 text-xs opacity-70">{item.stat?.count ?? 0} bookings</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
