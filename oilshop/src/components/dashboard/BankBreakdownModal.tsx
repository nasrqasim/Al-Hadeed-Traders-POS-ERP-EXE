"use client";

import { useState, useEffect } from "react";
import ERPModal from "@/components/erp/ui/ERPModal";
import Link from "next/link";
import { 
  Building2, 
  Wallet, 
  Smartphone, 
  ExternalLink, 
  ArrowUpRight, 
  ArrowDownLeft, 
  RefreshCw,
  PlusCircle,
  CreditCard
} from "lucide-react";

interface BankBreakdownModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function BankBreakdownModal({ isOpen, onClose }: BankBreakdownModalProps) {
  const [banks, setBanks] = useState<any[]>([]);
  const [cashBalance, setCashBalance] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!isOpen) return;

    async function loadData() {
      setIsLoading(true);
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
          setBanks(banksJson.data);
        }
        if (dashJson.ok && dashJson.data?.cashBank) {
          setCashBalance(dashJson.data.cashBank.current || 0);
        }
      } catch (err) {
        console.error("Failed to load bank breakdown:", err);
      } finally {
        setIsLoading(false);
      }
    }

    loadData();
  }, [isOpen]);

  const totalBankBalance = banks.reduce((sum, b) => sum + Number(b.balance || 0), 0);
  const grandTotal = totalBankBalance + cashBalance;

  const getAccountIcon = (name: string) => {
    const lower = name.toLowerCase();
    if (lower.includes("easypaisa") || lower.includes("jazzcash") || lower.includes("nayapay") || lower.includes("sadapay")) {
      return <Smartphone size={20} className="text-purple-600 dark:text-purple-400" />;
    }
    return <Building2 size={20} className="text-blue-600 dark:text-blue-400" />;
  };

  return (
    <ERPModal
      isOpen={isOpen}
      onClose={onClose}
      title="Bank & Cash Accounts Breakdown"
      size="xl"
    >
      <div className="space-y-6">
        {/* Header Summary */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-slate-900 text-white p-4 rounded-2xl">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total Liquid Funds</p>
            <h3 className="text-2xl font-black mt-1">Rs. {Math.round(grandTotal).toLocaleString()}</h3>
          </div>
          <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 p-4 rounded-2xl">
            <p className="text-[10px] font-black uppercase tracking-widest text-blue-600 dark:text-blue-400">Bank Accounts</p>
            <h3 className="text-2xl font-black text-blue-900 dark:text-blue-100 mt-1">Rs. {Math.round(totalBankBalance).toLocaleString()}</h3>
          </div>
          <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 p-4 rounded-2xl">
            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">Cash in Hand</p>
            <h3 className="text-2xl font-black text-emerald-900 dark:text-emerald-100 mt-1">Rs. {Math.round(cashBalance).toLocaleString()}</h3>
          </div>
        </div>

        {/* Bank & Digital Accounts List */}
        <div>
          <h4 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Bank & Digital Accounts</h4>
          
          {isLoading ? (
            <div className="p-8 text-center text-slate-400 font-bold">
              <RefreshCw className="animate-spin mx-auto mb-2" size={24} />
              Loading accounts...
            </div>
          ) : (
            <div className="space-y-3">
              {/* Cash in Hand Card */}
              <div className="flex items-center justify-between p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl hover:border-emerald-500 transition-all shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center">
                    <Wallet size={20} className="text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div>
                    <h5 className="text-sm font-black text-slate-900 dark:text-white">Cash in Hand (Counter)</h5>
                    <p className="text-[11px] text-slate-400 font-medium">Primary Shop Cash Box</p>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <p className="text-sm font-black text-slate-900 dark:text-white">
                      Rs. {Math.round(cashBalance).toLocaleString()}
                    </p>
                    <span className="text-[10px] font-bold text-emerald-600">Active</span>
                  </div>
                  <Link
                    href="/reports/bank-ledger?bankId=cash"
                    onClick={onClose}
                    className="p-2 text-slate-400 hover:text-maroon-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all"
                    title="View Cash in Hand Ledger"
                  >
                    <ExternalLink size={16} />
                  </Link>
                </div>
              </div>

              {/* Bank Accounts */}
              {banks.map((bank) => (
                <div 
                  key={bank._id || bank.id}
                  className="flex items-center justify-between p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl hover:border-blue-500 transition-all shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                      {getAccountIcon(bank.name)}
                    </div>
                    <div>
                      <h5 className="text-sm font-black text-slate-900 dark:text-white">{bank.name}</h5>
                      <p className="text-[11px] text-slate-400 font-mono">
                        A/C: {bank.accountNo || "No A/C #"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-sm font-black text-slate-900 dark:text-white">
                        Rs. {Number(bank.balance || 0).toLocaleString()}
                      </p>
                      <span className="text-[10px] font-bold text-blue-600">Verified</span>
                    </div>

                    <Link
                      href={`/reports/bank-ledger?bankId=${bank._id || bank.id}`}
                      onClick={onClose}
                      className="p-2 text-slate-400 hover:text-maroon-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-all"
                      title="View Customer Khata style Bank Ledger"
                    >
                      <ExternalLink size={16} />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Links */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <Link
              href="/maintain/banks"
              onClick={onClose}
              className="flex items-center gap-1.5 text-xs font-bold text-maroon-800 dark:text-maroon-400 hover:underline"
            >
              <PlusCircle size={14} /> Manage Banks
            </Link>
            <Link
              href="/reports/bank-ledger"
              onClick={onClose}
              className="flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
            >
              <Building2 size={14} /> Open Bank Ledger
            </Link>
          </div>

          <Link
            href="/dashboard/cash-banks"
            onClick={onClose}
            className="px-4 py-2 bg-maroon-800 text-white rounded-xl text-xs font-bold hover:bg-maroon-900 transition-all shadow-sm"
          >
            View Cash & Bank Book
          </Link>
        </div>
      </div>
    </ERPModal>
  );
}
