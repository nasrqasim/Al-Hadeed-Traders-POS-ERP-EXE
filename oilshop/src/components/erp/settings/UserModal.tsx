"use client";

import { useState, useEffect } from "react";
import { 
  X, 
  User, 
  Mail, 
  Shield, 
  Key, 
  Calendar, 
  CheckCircle2, 
  AlertCircle,
  FileText,
  Lock,
  Unlock,
  Trash2,
  Edit3,
  CheckSquare,
  Square
} from "lucide-react";

interface UserModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  user?: any;
}

export default function UserModal({ isOpen, onClose, onSuccess, user }: UserModalProps) {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    username: "",
    password: "",
    role: "salesman",
    financialYear: "2025-2026",
  });

  const [permissions, setPermissions] = useState<Record<string, boolean>>({
    // Action Restrictions
    can_edit: true,
    can_delete: false,

    // Core System Modules
    sales: true,
    purchases: true,
    banking: false,
    maintain: false,
    settings: false,

    // Detailed Report Checkboxes
    report_sales: true,
    report_purchases: true,
    report_customer_balances: true,
    report_supplier_balances: false,
    report_inventory: true,
    report_profit_loss: false,
    report_cash_bank: false,
    report_financial: false,
    report_salary: false,
  });

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user) {
      setFormData({
        name: user.name || "",
        email: user.email || "",
        username: user.username || "",
        password: "", // Don't pre-fill password for security
        role: user.role || "salesman",
        financialYear: user.financialYear || "2025-2026",
      });
      if (Array.isArray(user.permissions)) {
        const permMap: Record<string, boolean> = {
          can_edit: user.permissions.includes("can_edit") || user.permissions.includes("edit"),
          can_delete: user.permissions.includes("can_delete") || user.permissions.includes("delete"),
          sales: user.permissions.includes("sales"),
          purchases: user.permissions.includes("purchases"),
          banking: user.permissions.includes("banking"),
          maintain: user.permissions.includes("maintain"),
          settings: user.permissions.includes("settings"),

          // Reports granular
          report_sales: user.permissions.includes("report_sales") || user.permissions.includes("reports"),
          report_purchases: user.permissions.includes("report_purchases") || user.permissions.includes("reports"),
          report_customer_balances: user.permissions.includes("report_customer_balances") || user.permissions.includes("reports"),
          report_supplier_balances: user.permissions.includes("report_supplier_balances") || user.permissions.includes("reports"),
          report_inventory: user.permissions.includes("report_inventory") || user.permissions.includes("reports"),
          report_profit_loss: user.permissions.includes("report_profit_loss") || (user.permissions.includes("reports") && user.role === "admin"),
          report_cash_bank: user.permissions.includes("report_cash_bank") || user.permissions.includes("reports"),
          report_financial: user.permissions.includes("report_financial") || (user.permissions.includes("reports") && user.role === "admin"),
          report_salary: user.permissions.includes("report_salary") || user.permissions.includes("reports"),
        };
        setPermissions(permMap);
      }
    } else {
      setFormData({
        name: "",
        email: "",
        username: "",
        password: "",
        role: "salesman",
        financialYear: "2025-2026",
      });
      setPermissions({
        can_edit: true,
        can_delete: false,
        sales: true,
        purchases: true,
        banking: false,
        maintain: false,
        settings: false,
        report_sales: true,
        report_purchases: true,
        report_customer_balances: true,
        report_supplier_balances: false,
        report_inventory: true,
        report_profit_loss: false,
        report_cash_bank: false,
        report_financial: false,
        report_salary: false,
      });
    }
  }, [user, isOpen]);

  const toggleSelectAll = (select: boolean) => {
    const updated: Record<string, boolean> = {};
    Object.keys(permissions).forEach(k => {
      updated[k] = select;
    });
    setPermissions(updated);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      const activePermissions = Object.entries(permissions)
        .filter(([_, allowed]) => allowed)
        .map(([key]) => key);

      // If any report is selected, also add generic 'reports' tag
      const hasAnyReport = activePermissions.some(p => p.startsWith("report_"));
      if (hasAnyReport && !activePermissions.includes("reports")) {
        activePermissions.push("reports");
      }

      const payload = {
        ...formData,
        permissions: activePermissions
      };

      const url = user?._id || user?.id ? `/api/users/${user._id || user.id}` : "/api/users";
      const method = user?._id || user?.id ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (data.ok) {
        onSuccess();
        onClose();
      } else {
        setError(data.message || data.error || "Failed to save user");
      }
    } catch (err: any) {
      setError(err.message || "Failed to save user");
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overflow-y-auto">
      <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={onClose} />
      
      <div className="relative bg-white dark:bg-slate-900 w-full max-w-2xl rounded-[2.5rem] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 my-8 max-h-[90vh] flex flex-col">
        {/* Modal Header */}
        <div className="p-6 sm:p-8 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-maroon-800 text-white rounded-2xl shadow-sm shadow-maroon-900/30">
              <User size={22} />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-800 dark:text-slate-100">
                {user ? "Edit User Permissions" : "Add New User Account"}
              </h2>
              <p className="text-xs font-medium text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                Granular Control & Authorities (اختیارات اور چیک مارکس)
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-full transition-colors text-slate-400">
            <X size={20} />
          </button>
        </div>

        {/* Modal Form Scrollable Body */}
        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6 overflow-y-auto custom-scrollbar flex-1">
          {error && (
            <div className="p-4 bg-rose-50 border border-rose-100 text-rose-600 rounded-2xl flex items-center gap-3 text-sm font-bold">
              <AlertCircle size={18} />
              {error}
            </div>
          )}

          {/* Quick Super Admin Notice */}
          <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 rounded-2xl flex items-center gap-2.5 text-xs font-bold text-amber-800 dark:text-amber-300">
            <Shield size={16} className="text-amber-600 shrink-0" />
            <span>
              <strong>Super Admin Login:</strong> Username <code className="bg-amber-200/60 px-1 py-0.5 rounded text-amber-900 dark:text-amber-100 font-mono">admin</code> | Password <code className="bg-amber-200/60 px-1 py-0.5 rounded text-amber-900 dark:text-amber-100 font-mono">admin123</code> یا <code className="bg-amber-200/60 px-1 py-0.5 rounded text-amber-900 dark:text-amber-100 font-mono">123456</code>
            </span>
          </div>

          {/* User Basic Info Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Full Name</label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  required
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-maroon-800/30"
                  placeholder="e.g. Nasr Qasim / Staff Member"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Email</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-maroon-800/30"
                  placeholder="user@alhadid.com"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Username (Login ID)</label>
              <div className="relative">
                <Shield className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  required
                  type="text"
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-maroon-800/30"
                  placeholder="e.g. salesman1"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                Password {user ? "(Leave blank to keep unchanged)" : ""}
              </label>
              <div className="relative">
                <Key className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  required={!user}
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-maroon-800/30"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Role Type</label>
              <select
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-white outline-none cursor-pointer"
              >
                <option value="admin">Administrator / Manager</option>
                <option value="superadmin">Super Admin</option>
                <option value="salesman">Salesman / Counter Cashier</option>
                <option value="dataentry">Data Entry Operator</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Financial Year</label>
              <select
                value={formData.financialYear}
                onChange={(e) => setFormData({ ...formData, financialYear: e.target.value })}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-800 dark:text-white outline-none cursor-pointer"
              >
                <option value="2025-2026">2025-2026 (Active)</option>
                <option value="2024-2025">2024-2025</option>
              </select>
            </div>
          </div>

          {/* Quick Select All / None */}
          <div className="flex items-center justify-between pt-2">
            <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Authority & Permissions Matrix
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => toggleSelectAll(true)}
                className="text-[11px] font-bold text-maroon-800 dark:text-rose-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <CheckSquare size={12} /> Select All
              </button>
              <span className="text-slate-300">•</span>
              <button
                type="button"
                onClick={() => toggleSelectAll(false)}
                className="text-[11px] font-bold text-slate-500 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Square size={12} /> Deselect All
              </button>
            </div>
          </div>

          {/* SECTION 1: Action Restrictions (Edit & Delete Controls) */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-3">
            <div className="flex items-center gap-2">
              <Lock size={15} className="text-maroon-800 dark:text-rose-400" />
              <h4 className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider">
                1. Entry Edit & Delete Authorities (تبدیلی اور ڈیلیٹ کی پابندی)
              </h4>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                permissions.can_edit 
                  ? "bg-emerald-50/80 border-emerald-300 text-emerald-950 dark:bg-emerald-950/30 dark:border-emerald-800/60 dark:text-white" 
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500"
              }`}>
                <input
                  type="checkbox"
                  checked={!!permissions.can_edit}
                  onChange={(e) => setPermissions({ ...permissions, can_edit: e.target.checked })}
                  className="mt-0.5 w-4 h-4 text-emerald-600 rounded border-slate-300 cursor-pointer"
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <Edit3 size={13} className="text-emerald-700 dark:text-emerald-400" />
                    <p className="text-xs font-black">Allow Edit Entries (ترمیم کی اجازت)</p>
                  </div>
                  <p className="text-[10px] opacity-75 mt-0.5">اگر ان چیک ہو تو سیو ہونے کے بعد اینٹری ایڈٹ نہیں ہوگی۔</p>
                </div>
              </label>

              <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                permissions.can_delete 
                  ? "bg-rose-50/80 border-rose-300 text-rose-950 dark:bg-rose-950/30 dark:border-rose-800/60 dark:text-white" 
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500"
              }`}>
                <input
                  type="checkbox"
                  checked={!!permissions.can_delete}
                  onChange={(e) => setPermissions({ ...permissions, can_delete: e.target.checked })}
                  className="mt-0.5 w-4 h-4 text-rose-600 rounded border-slate-300 cursor-pointer"
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <Trash2 size={13} className="text-rose-700 dark:text-rose-400" />
                    <p className="text-xs font-black">Allow Delete Entries (ڈیلیٹ کی اجازت)</p>
                  </div>
                  <p className="text-[10px] opacity-75 mt-0.5">اگر ان چیک ہو تو یہ یوزر کوئی بھی بل یا ٹرانزیکشن ڈیلیٹ نہیں کر سکے گا۔</p>
                </div>
              </label>
            </div>
          </div>

          {/* SECTION 2: Core System Modules */}
          <div className="space-y-2">
            <h4 className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              2. Core Operational Modules (بنیادی ماڈیولز)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                { key: "sales", label: "Sales & Invoicing", desc: "بلنگ، کوٹیشن، سیل آرڈر اور سیل ریٹرن" },
                { key: "purchases", label: "Purchases & Inward", desc: "پرچیز انوائس، آرڈر اور اسٹاک ان" },
                { key: "banking", label: "Banking & Fund Transfers", desc: "بینک لیجر، رسیدیں اور فنڈ ٹرانسفر" },
                { key: "maintain", label: "Master Data (Maintain)", desc: "آئٹمز، کسٹمرز، وینڈرز اور ابتدائی بیلنس" },
                { key: "settings", label: "System Control & Settings", desc: "یوزرز، مالیاتی سال، بیک اپ اور سیٹنگز" },
              ].map((perm) => (
                <label
                  key={perm.key}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                    permissions[perm.key]
                      ? "bg-rose-50/70 border-rose-200 text-rose-950 dark:bg-rose-950/30 dark:border-rose-900/40 dark:text-white"
                      : "bg-slate-50 border-slate-200/80 text-slate-500 dark:bg-slate-800/40 dark:border-slate-800"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={!!permissions[perm.key]}
                    onChange={(e) => setPermissions({ ...permissions, [perm.key]: e.target.checked })}
                    className="mt-0.5 w-4 h-4 text-maroon-800 rounded border-slate-300 cursor-pointer"
                  />
                  <div>
                    <p className="text-xs font-black">{perm.label}</p>
                    <p className="text-[10px] opacity-75">{perm.desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* SECTION 3: Granular Reports & Ledgers Checkboxes */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <FileText size={15} className="text-maroon-800 dark:text-rose-400" />
              <h4 className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider">
                3. Granular Report Checkboxes (انفرادی رپورٹس کی رسائی)
              </h4>
            </div>
            <p className="text-[11px] text-slate-400">
              صرف ان رپورٹس پر نشان لگائیں جنہیں یہ یوزر دیکھ سکتا ہے۔ باقی تمام رپورٹس اس کے لیے بند رہیں گی۔
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                { key: "report_sales", label: "Sale Reports", desc: "سیلز سمری، رجسٹر، سیلز ایکٹیویٹی" },
                { key: "report_purchases", label: "Purchase Reports", desc: "خریداری سمری اور رجسٹر" },
                { key: "report_customer_balances", label: "Customer Balances (گاہکوں کا کھاتہ)", desc: "کسٹمر بقایا جات اور ریکوری لسٹ" },
                { key: "report_supplier_balances", label: "Vendor / Supplier Balances", desc: "سپلائرز کے واجب الادا بقایا جات" },
                { key: "report_inventory", label: "Inventory & Stock Ledger", desc: "اسٹاک لیجر، بیلنس اور لو اسٹاک الرٹس" },
                { key: "report_profit_loss", label: "Profit & Loss / P&L", desc: "خالص نفع و نقصان اور مارجنز کی رپورٹ" },
                { key: "report_cash_bank", label: "Cash & Bank Ledger / Daybook", desc: "روزنامچہ، بینک لیجر اور کیش بُک" },
                { key: "report_financial", label: "Financial Health & Balance Sheet", desc: "ٹرائل بیلنس، فنانشل ہیلتھ اور کیش فلو" },
                { key: "report_salary", label: "Salary & Staff Loans", desc: "ملازمین کی تنخواہ اور ایڈوانس لون رپورٹ" },
              ].map((rep) => (
                <label
                  key={rep.key}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                    permissions[rep.key]
                      ? "bg-blue-50/70 border-blue-200 text-blue-950 dark:bg-blue-950/30 dark:border-blue-900/40 dark:text-white"
                      : "bg-slate-50 border-slate-200/80 text-slate-500 dark:bg-slate-800/40 dark:border-slate-800"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={!!permissions[rep.key]}
                    onChange={(e) => setPermissions({ ...permissions, [rep.key]: e.target.checked })}
                    className="mt-0.5 w-4 h-4 text-blue-600 rounded border-slate-300 cursor-pointer"
                  />
                  <div>
                    <p className="text-xs font-black">{rep.label}</p>
                    <p className="text-[10px] opacity-75">{rep.desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Submit Button */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              disabled={isLoading}
              type="submit"
              className="w-full py-4 bg-maroon-800 text-white rounded-2xl font-black shadow-lg shadow-maroon-900/20 hover:bg-maroon-700 hover:-translate-y-0.5 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-3 cursor-pointer"
            >
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <CheckCircle2 size={20} />
              )}
              {user ? "Update User & Permissions" : "Save & Create User Account"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
