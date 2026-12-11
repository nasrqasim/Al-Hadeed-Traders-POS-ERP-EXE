"use client";

import { useState, useEffect, useMemo } from "react";
import ERPModal from "@/components/erp/ui/ERPModal";
import { ArrowRightLeft, AlertCircle, CheckCircle2, RefreshCw, Wallet, Building2 } from "lucide-react";

interface FundTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  defaultFromAccountId?: string;
}

export default function FundTransferModal({
  isOpen,
  onClose,
  onSuccess,
  defaultFromAccountId
}: FundTransferModalProps) {
  const [banks, setBanks] = useState<any[]>([]);
  const [cashBalance, setCashBalance] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [fromAccountId, setFromAccountId] = useState(defaultFromAccountId || "cash");
  const [toAccountId, setToAccountId] = useState("");
  const [amount, setAmount] = useState<number | "">("");
  const [date, setDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [reference, setReference] = useState("");
  const [narration, setNarration] = useState("");

  // Load banks and cash balance
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg("");
    setSubmitting(false);

    async function loadAccounts() {
      setLoading(true);
      try {
        const [banksRes, dashRes] = await Promise.all([
          fetch("/api/banks"),
          fetch("/api/dashboard")
        ]);
        const [banksJson, dashJson] = await Promise.all([
          banksRes.json(),
          dashRes.json()
        ]);

        if (banksJson.ok) {
          setBanks(banksJson.data || []);
        }
        if (dashJson.ok && dashJson.data?.cashBank) {
          setCashBalance(dashJson.data.cashBank.current || 0);
        }
      } catch (err) {
        console.error("Failed to load accounts for transfer:", err);
      } finally {
        setLoading(false);
      }
    }

    loadAccounts();
  }, [isOpen]);

  useEffect(() => {
    if (defaultFromAccountId) {
      setFromAccountId(defaultFromAccountId);
    }
  }, [defaultFromAccountId]);

  // Combine cash account with bank accounts
  const allAccounts = useMemo(() => {
    const list = [
      {
        id: "cash",
        name: "Cash in Hand (Counter)",
        type: "Cash",
        balance: cashBalance,
        accountNo: "SHOP-CASH"
      },
      ...banks.map(b => ({
        id: String(b._id || b.id),
        name: b.name,
        type: "Bank",
        balance: Number(b.balance || 0),
        accountNo: b.accountNo || b.branch || ""
      }))
    ];
    return list;
  }, [cashBalance, banks]);

  const selectedFromAccount = useMemo(() => {
    return allAccounts.find(a => a.id === fromAccountId) || allAccounts[0];
  }, [allAccounts, fromAccountId]);

  const selectedToAccount = useMemo(() => {
    return allAccounts.find(a => a.id === toAccountId) || null;
  }, [allAccounts, toAccountId]);

  // Validation
  const numAmount = Number(amount) || 0;
  const availableBalance = selectedFromAccount ? Number(selectedFromAccount.balance || 0) : 0;
  const isInsufficient = numAmount > availableBalance;
  const isSameAccount = fromAccountId && toAccountId && fromAccountId === toAccountId;
  const canSubmit = numAmount > 0 && !isInsufficient && toAccountId && !isSameAccount && !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setErrorMsg("");

    try {
      const res = await fetch("/api/banks/fund-transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromAccountId,
          toAccountId,
          amount: numAmount,
          date,
          reference,
          narration
        })
      });

      const json = await res.json();
      if (res.ok && json.ok) {
        alert(`Transfer Successful!\nVoucher: ${json.data?.voucherNo}\nPKR ${numAmount.toLocaleString()} transferred to ${selectedToAccount?.name}`);
        if (onSuccess) onSuccess();
        onClose();
      } else {
        setErrorMsg(json.message || "Failed to process transfer");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Network error occurred");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ERPModal
      isOpen={isOpen}
      onClose={onClose}
      title="Inter-Account Fund Transfer"
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* From / To visual header cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 relative">
          {/* Source Account */}
          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
              Transfer From (Source)
            </span>
            <select
              value={fromAccountId}
              onChange={(e) => {
                setFromAccountId(e.target.value);
                if (e.target.value === toAccountId) {
                  setToAccountId("");
                }
              }}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-maroon-800"
            >
              {allAccounts.map(a => (
                <option key={a.id} value={a.id}>
                  {a.type === "Cash" ? "💵" : "🏦"} {a.name} (Bal: PKR {Math.round(a.balance).toLocaleString()})
                </option>
              ))}
            </select>
            <div className="mt-3 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Available Balance:</span>
              <span className={`font-black ${availableBalance < 0 ? 'text-rose-600' : 'text-slate-900 dark:text-white'}`}>
                PKR {Math.round(availableBalance).toLocaleString()}
              </span>
            </div>
          </div>

          {/* Destination Account */}
          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
              Transfer To (Destination)
            </span>
            <select
              value={toAccountId}
              onChange={(e) => setToAccountId(e.target.value)}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-600"
              required
            >
              <option value="">-- Select Destination Account --</option>
              {allAccounts
                .filter(a => a.id !== fromAccountId)
                .map(a => (
                  <option key={a.id} value={a.id}>
                    {a.type === "Cash" ? "💵" : "🏦"} {a.name} (Bal: PKR {Math.round(a.balance).toLocaleString()})
                  </option>
                ))}
            </select>
            <div className="mt-3 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Current Balance:</span>
              <span className="font-black text-slate-900 dark:text-white">
                {selectedToAccount ? `PKR ${Math.round(selectedToAccount.balance).toLocaleString()}` : "-"}
              </span>
            </div>
          </div>
        </div>

        {/* Amount Input with strict validation alert */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center justify-between">
            <span>Transfer Amount (PKR) <span className="text-rose-500">*</span></span>
            {numAmount > 0 && (
              <span className="text-[11px] font-bold text-slate-400">
                Rs. {numAmount.toLocaleString()}
              </span>
            )}
          </label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-black text-sm">PKR</span>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value === "" ? "" : Number(e.target.value))}
              placeholder="0.00"
              min="1"
              className={`w-full pl-14 pr-4 py-3 bg-white dark:bg-slate-900 border ${
                isInsufficient ? 'border-rose-500 focus:ring-rose-500/20' : 'border-slate-200 dark:border-slate-700 focus:ring-maroon-800/10'
              } rounded-2xl text-lg font-black text-slate-900 dark:text-white outline-none transition-all`}
              required
            />
          </div>

          {/* Insufficient Balance Error Alert */}
          {isInsufficient && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded-xl flex items-center gap-2.5 text-xs font-bold text-rose-600 dark:text-rose-400">
              <AlertCircle size={18} className="shrink-0 text-rose-500" />
              <span>
                ⛔ <strong>Insufficient Balance!</strong> {selectedFromAccount?.name} has only <strong>PKR {Math.round(availableBalance).toLocaleString()}</strong>. You cannot transfer <strong>PKR {numAmount.toLocaleString()}</strong>.
              </span>
            </div>
          )}
        </div>

        {/* Date & Reference */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none"
              required
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Reference / Slip # (Optional)</label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. Online Ref / Cheque #"
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none"
            />
          </div>
        </div>

        {/* Narration */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Remarks / Description</label>
          <textarea
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            placeholder="e.g. Counter cash deposit into Meezan Bank / Liquidity rebalancing"
            rows={2}
            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 outline-none resize-none"
          />
        </div>

        {errorMsg && (
          <div className="p-3 bg-red-50 text-red-600 rounded-xl text-xs font-bold flex items-center gap-2">
            <AlertCircle size={16} /> {errorMsg}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="flex items-center gap-2 px-7 py-2.5 bg-maroon-800 text-white rounded-xl text-xs font-black uppercase tracking-wider hover:bg-maroon-900 transition-all shadow-md shadow-maroon-800/20 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <RefreshCw size={14} className="animate-spin" /> Processing...
              </>
            ) : (
              <>
                <ArrowRightLeft size={14} /> Transfer Funds Now
              </>
            )}
          </button>
        </div>
      </form>
    </ERPModal>
  );
}
