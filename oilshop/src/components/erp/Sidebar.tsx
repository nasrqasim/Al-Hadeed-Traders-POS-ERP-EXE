"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, LogOut, X } from "lucide-react";
import { ERPNavItem } from "@/types/erp";
import { erpModules } from "./nav";
import { useState, memo, useMemo, useEffect } from "react";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";
import SyncIndicator from "@/components/layout/SyncIndicator";
import { signOut } from "next-auth/react";

// Move utility function outside to prevent re-creation
const isChildActive = (item: ERPNavItem, pathname: string): boolean => {
  if (pathname === item.href) return true;
  if (item.submenu) {
    return item.submenu.some(sub => isChildActive(sub, pathname));
  }
  return false;
};

const MenuItem = memo(({ 
  item, 
  depth = 0, 
  pathname, 
  onNavigate 
}: { 
  item: ERPNavItem; 
  depth?: number; 
  pathname: string;
  onNavigate?: () => void;
}) => {
  const isActive = useMemo(() => isChildActive(item, pathname), [item, pathname]);
  const [isOpen, setIsOpen] = useState(isActive);
  
  // Keep open state synced if route changes
  useEffect(() => {
    if (isActive) setIsOpen(true);
  }, [isActive]);

  const Icon = item.icon;
  const hasSubmenu = item.submenu && item.submenu.length > 0;
  const isReportCategory = depth === 1 && item.submenu && item.submenu.length > 0;

  return (
    <div>
      {hasSubmenu ? (
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition-colors ${
            isActive && depth === 0 ? "bg-maroon-800 text-white" : "hover:bg-slate-900 hover:text-white"
          } ${depth > 0 ? "text-sm" : "font-medium"} ${isReportCategory ? "text-amber-400" : ""}`}
          style={{ paddingLeft: depth > 0 ? `${depth * 1.5 + 0.75}rem` : "0.75rem" }}
        >
          <div className="flex items-center gap-3">
            {Icon && <Icon size={20} />}
            <span className={depth > 0 ? "text-xs" : "text-sm"}>{item.title}</span>
          </div>
          <ChevronRight size={14} className={`transition-transform ${isOpen ? "rotate-90" : ""}`} />
        </button>
      ) : (
        <Link
          href={item.href}
          onClick={() => {
            if (onNavigate) onNavigate();
          }}
          className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${
            pathname === item.href ? "bg-maroon-800 text-white" : "hover:bg-slate-900 hover:text-white"
          } ${depth > 0 ? "text-sm" : "font-medium"}`}
          style={{ paddingLeft: depth > 0 ? `${depth * 1.5 + 0.75}rem` : "0.75rem" }}
        >
          {Icon && <Icon size={20} />}
          <span className={depth > 0 ? "text-xs" : "text-sm"}>{item.title}</span>
        </Link>
      )}

      {isOpen && hasSubmenu && (
        <div className="mt-1 space-y-1">
          {item.submenu?.map((sub) => (
            <MenuItem 
              key={sub.title} 
              item={sub} 
              depth={depth + 1} 
              pathname={pathname} 
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}
    </div>
  );
});

MenuItem.displayName = "MenuItem";

interface SidebarProps {
  user: {
    name: string;
    role: string;
    permissions?: string[];
  };
  isOpen?: boolean;
  onClose?: () => void;
}

export default function Sidebar({ user, isOpen = false, onClose }: SidebarProps) {
  const pathname = usePathname();
  
  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpen && (
        <div 
          onClick={onClose}
          className="fixed inset-0 bg-black/60 z-40 backdrop-blur-sm lg:hidden transition-opacity"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Drawer on Mobile / Fixed Sidebar on Desktop */}
      <aside 
        className={`fixed left-0 top-0 h-full w-72 sm:w-80 lg:w-64 bg-[#0B1120] dark:bg-[#0F172A] border-r border-slate-800/80 dark:border-[#334155] text-slate-300 flex flex-col z-50 transition-transform duration-300 ease-in-out ${
          isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Logo & Close Button */}
        <div className="p-4 sm:p-6 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-maroon-800 rounded flex items-center justify-center text-white font-bold">
              A
            </div>
            <div>
              <h1 className="text-white font-bold leading-none uppercase">Al Hadeed</h1>
              <p className="text-[10px] text-slate-500 tracking-tighter">Al Hadeed Traders</p>
            </div>
          </div>
          {/* Mobile Close Button */}
          <button 
            onClick={onClose}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors focus:outline-none"
            aria-label="Close sidebar"
          >
            <X size={20} />
          </button>
        </div>

        {/* Mobile-only Sync and Install Banner */}
        <div className="sm:hidden px-4 pt-3 flex items-center justify-between gap-2 border-b border-slate-800/60 pb-3">
          <SyncIndicator />
          <InstallAppButton variant="header" />
        </div>

        {/* Navigation Modules */}
        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1 custom-scrollbar">
          {erpModules
            .filter((item) => {
              const r = (user?.role || "").toLowerCase().replace(/\s+/g, "");
              const isSuperAdmin = r === "superadmin" || r === "admin";
              if (isSuperAdmin) return true;

              const perms = Array.isArray(user?.permissions) ? user.permissions : [];
              if (perms.length === 0) {
                // Fallback role-based matching
                const isSalesUser = r === "salesuser" || r === "sales_user";
                if (isSalesUser) {
                  return ["Dashboard", "Sales", "Maintain", "WhatsApp Center", "Reports"].includes(item.title);
                }
                return !item.roles || item.roles.includes(user?.role as any);
              }

              // Permission-based module access
              if (item.title === "Dashboard" || item.title === "AI Studio" || item.title === "WhatsApp Center") return true;
              if (item.title === "Sales") return perms.includes("sales");
              if (item.title === "Purchases") return perms.includes("purchases");
              if (item.title === "Maintain") return perms.includes("maintain");
              if (item.title === "Banking") return perms.includes("banking");
              if (item.title === "Settings") return perms.includes("settings");
              if (item.title === "Reports") {
                return perms.includes("reports") || perms.some(p => p.startsWith("report_"));
              }
              return !item.roles || item.roles.includes(user?.role as any);
            })
            .map((item) => {
              const r = (user?.role || "").toLowerCase().replace(/\s+/g, "");
              const isSuperAdmin = r === "superadmin" || r === "admin";
              const perms = Array.isArray(user?.permissions) ? user.permissions : [];

              // If non-admin user has granular report permissions, filter the reports tree
              if (!isSuperAdmin && item.title === "Reports" && item.submenu && perms.some(p => p.startsWith("report_"))) {
                const filteredReportSubmenu = item.submenu.filter((sub) => {
                  if (sub.title === "Purchase Reports") return perms.includes("report_purchases") || perms.includes("report_supplier_balances");
                  if (sub.title === "Sale Reports") return perms.includes("report_sales") || perms.includes("report_customer_balances");
                  if (sub.title === "Inventory Reports") return perms.includes("report_inventory");
                  if (sub.title === "Financial Reports") return perms.includes("report_profit_loss") || perms.includes("report_cash_bank") || perms.includes("report_financial");
                  if (sub.title === "Salary Reports") return perms.includes("report_salary");
                  return true;
                }).map((sub) => {
                  if (sub.title === "Purchase Reports" && sub.submenu && !perms.includes("report_purchases") && perms.includes("report_supplier_balances")) {
                    return { ...sub, submenu: sub.submenu.filter(s => s.title === "Vendor Balances") };
                  }
                  if (sub.title === "Sale Reports" && sub.submenu && !perms.includes("report_sales") && perms.includes("report_customer_balances")) {
                    return { ...sub, submenu: sub.submenu.filter(s => s.title === "Customer Balances") };
                  }
                  if (sub.title === "Financial Reports" && sub.submenu) {
                    return {
                      ...sub,
                      submenu: sub.submenu.filter(s => {
                        if (s.title === "Profit & Loss") return perms.includes("report_profit_loss");
                        if (s.title === "Bank Ledger (Khata)" || s.title === "Ledger Report" || s.title === "Cash Flow Management") return perms.includes("report_cash_bank");
                        return perms.includes("report_financial");
                      })
                    };
                  }
                  return sub;
                });

                return (
                  <MenuItem 
                    key={item.title} 
                    item={{ ...item, submenu: filteredReportSubmenu }} 
                    pathname={pathname} 
                    onNavigate={onClose}
                  />
                );
              }

              const isSalesUser = r === "salesuser" || r === "sales_user";
              if (isSalesUser && item.submenu && !isSuperAdmin) {
                let filteredSubmenu = item.submenu;
                if (item.title === "Maintain") {
                  filteredSubmenu = item.submenu.filter((sub) => 
                    ["Customers", "Customer Balances"].includes(sub.title)
                  );
                } else if (item.title === "Sales") {
                  filteredSubmenu = item.submenu.filter((sub) => 
                    ["Sale Invoice", "Sale Return", "POS Counter Sale"].includes(sub.title)
                  );
                }
                return (
                  <MenuItem 
                    key={item.title} 
                    item={{ ...item, submenu: filteredSubmenu }} 
                    pathname={pathname} 
                    onNavigate={onClose}
                  />
                );
              }

              return (
                <MenuItem 
                  key={item.title} 
                  item={item} 
                  pathname={pathname} 
                  onNavigate={onClose}
                />
              );
            })}
        </nav>

        {/* PWA Install Button for Mobile & Desktop */}
        <InstallAppButton variant="sidebar" />

        {/* User Profile & Logout */}
        <div className="p-4 border-t border-slate-800 bg-slate-950">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-slate-800 rounded-full flex items-center justify-center text-xs font-bold text-white uppercase">
                {user?.name?.charAt(0) || "U"}
              </div>
              <div className="truncate max-w-[130px]">
                <p className="text-xs font-bold text-white leading-none truncate">{user?.name || "User"}</p>
                <p className="text-[10px] text-slate-500 mt-1 uppercase font-black tracking-widest truncate">{user?.role || "Guest"}</p>
              </div>
            </div>
            <button 
              onClick={() => signOut()}
              className="text-slate-500 hover:text-white transition-colors p-1.5"
              title="Sign out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
