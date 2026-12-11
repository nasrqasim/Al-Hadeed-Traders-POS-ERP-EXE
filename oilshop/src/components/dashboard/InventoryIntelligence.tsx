"use client";

import { useState, useEffect } from "react";
import { Box, ExternalLink, AlertTriangle, MapPin, Package, AlertCircle, CheckCircle2, Warehouse } from "lucide-react";
import Link from "next/link";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, Legend } from 'recharts';

export default function InventoryIntelligence() {
  const [activeTab, setActiveTab] = useState("Overview");
  const [categoryData, setCategoryData] = useState<any[]>([]);
  const [alertsData, setAlertsData] = useState<any[]>([]);
  const [locationsData, setLocationsData] = useState<any[]>([]);
  const [agingData, setAgingData] = useState<any[]>([
    { label: "0-30 days", progress: 65, color: "bg-emerald-500", text: "text-emerald-500" },
    { label: "31-60 days", progress: 20, color: "bg-amber-500", text: "text-amber-500" },
    { label: "61-90 days", progress: 10, color: "bg-orange-400", text: "text-orange-500" },
    { label: "90+ days", progress: 5, color: "bg-rose-600", text: "text-rose-600" },
  ]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchInvData = async () => {
      try {
        const [dashRes, itemsRes] = await Promise.all([
          fetch("/api/dashboard"),
          fetch("/api/items")
        ]);
        const [dashJson, itemsJson] = await Promise.all([
          dashRes.json(),
          itemsRes.json()
        ]);

        if (dashJson.ok && Array.isArray(dashJson.data.categoryData)) {
          setCategoryData(dashJson.data.categoryData);
        }

        if (itemsJson.ok && Array.isArray(itemsJson.data)) {
          const allItems = itemsJson.data;

          // Filter out vehicle wash / labor services from physical inventory tracking & alerts
          const isServiceItem = (item: any) => {
            if (!item) return false;
            if (item.isService === true || item.type === "service") return true;
            const name = String(item.name || item.title || item.itemName || "").toLowerCase();
            const code = String(item.code || item.itemCode || "");
            const cat = String(item.category || item.categoryName || "").toLowerCase();
            return code.startsWith("701") || code.startsWith("702") || cat.includes("service") || cat.includes("wash") || name.includes("wash service") || name.startsWith("wash ");
          };

          const physicalItems = allItems.filter((i: any) => !isServiceItem(i));

          // 1. Alerts: Out of stock & low stock (physical oils & goods only)
          const alerts: any[] = [];
          for (const item of physicalItems) {
            const qty = Number(item.stockQtyCartons) ?? Number(item.currentStock) ?? Number(item.stockQty) ?? 0;
            const reorder = Number(item.reorderLevel) || 5;

            if (qty <= 0) {
              alerts.push({
                item: item.name || item.title || "Engine Oil",
                type: "OUT OF STOCK",
                qty: "0 Cartons",
                threshold: `${reorder} Cartons`,
                color: "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border-rose-200 dark:border-rose-900/40",
                icon: AlertCircle
              });
            } else if (qty <= reorder) {
              alerts.push({
                item: item.name || item.title || "Engine Oil",
                type: "LOW STOCK",
                qty: `${qty} Cartons`,
                threshold: `${reorder} Cartons`,
                color: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border-amber-200 dark:border-amber-900/40",
                icon: AlertTriangle
              });
            }
          }
          setAlertsData(alerts.slice(0, 10));

          // 2. Locations: Single Unified Main Location (Main Shop & Central Warehouse)
          const totalStock = physicalItems.reduce((s: number, i: any) => s + (Number(i.stockQtyCartons) || Number(i.stockQty) || 0), 0);
          const totalVal = physicalItems.reduce((s: number, i: any) => {
            const q = Number(i.stockQtyCartons) || Number(i.stockQty) || 0;
            const r = Number(i.purchaseRate) || Number(i.rate) || 0;
            return s + (q * r);
          }, 0);

          setLocationsData([
            {
              name: "Main Shop & Central Warehouse (دکان اور مرکزی گودام)",
              qty: `${Math.round(totalStock).toLocaleString()} Cartons`,
              value: `Rs. ${Math.round(totalVal).toLocaleString()}`,
              capacity: 100,
              itemsCount: physicalItems.length,
              status: "Primary Facility (تمام اسٹاک یہاں محفوظ ہے)"
            }
          ]);
        }
      } catch (e) {
        console.error("InventoryIntelligence error:", e);
      } finally {
        setIsLoading(false);
      }
    };
    fetchInvData();
  }, []);

  const tabs = [
    { id: "Overview", icon: Box, label: "Overview & Aging" },
    { id: "Alerts", icon: AlertTriangle, label: `Stock Alerts (${alertsData.length})` },
    { id: "Locations", icon: MapPin, label: "Godam Locations" }
  ];

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 lg:p-8 shadow-sm border border-slate-100 dark:border-slate-800 h-full flex flex-col transition-all duration-300">
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="p-2 bg-maroon-50 dark:bg-maroon-900/30 text-maroon-800 dark:text-maroon-400 rounded-lg">
              <Box size={18} />
            </div>
            <h2 className="text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight">Inventory Intelligence</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Stock levels, alerts, and godam distribution</p>
        </div>
        <Link 
          href="/reports/inventory/ledger" 
          className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-maroon-800 transition-colors border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          Stock Ledger
          <ExternalLink size={12} />
        </Link>
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-2 rounded-xl text-[10px] uppercase tracking-widest font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === tab.id 
                ? "bg-maroon-800 text-white shadow-md" 
                : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <tab.icon size={12} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
        {activeTab === "Overview" && (
          <div className="space-y-6">
            <div className="flex gap-4">
              <div className="flex-1 h-48 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-800 p-2">
                <div className="h-full w-full">
                  {categoryData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={categoryData} cx="50%" cy="50%" innerRadius={40} outerRadius={60} paddingAngle={2} dataKey="value">
                          {categoryData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                        </Pie>
                        <RechartsTooltip contentStyle={{ backgroundColor: '#0f172a', border: 'none', borderRadius: '8px', color: '#fff' }} formatter={(value) => `Rs. ${(value as number).toLocaleString()}`} />
                        <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '9px', fontWeight: 'bold' }}/>
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center p-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-400">
                      <Box size={24} className="mb-2 opacity-40" />
                      <p className="text-xs font-bold">No inventory categories yet</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Aging breakdown */}
              <div className="w-1/2 flex flex-col justify-between py-1">
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Inventory Aging</h4>
                {agingData.map((item) => (
                  <div key={item.label} className="space-y-1">
                    <div className="flex justify-between text-[11px] font-bold">
                      <span className="text-slate-600 dark:text-slate-400">{item.label}</span>
                      <span className={item.text}>{item.progress}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div 
                        className={`h-full ${item.color} rounded-full transition-all duration-1000`}
                        style={{ width: `${item.progress}%` }}
                      ></div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Alerts Tab */}
        {activeTab === "Alerts" && (
          <div className="space-y-3">
            {alertsData.length > 0 ? (
              alertsData.map((alert, idx) => (
                <div key={idx} className={`p-4 rounded-2xl border transition-all ${alert.color}`}>
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-lg bg-white/60 dark:bg-slate-900/40">
                      <alert.icon size={16} />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 font-mono">
                          {alert.type}
                        </span>
                      </div>
                      <p className="text-xs font-black mb-1">{alert.item}</p>
                      <div className="flex items-center gap-3 text-[10px] font-medium opacity-80">
                        <span>Current Stock: <span className="font-bold font-mono">{alert.qty}</span></span>
                        <span>•</span>
                        <span>Reorder Level: <span className="font-bold font-mono">{alert.threshold}</span></span>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-8 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                <CheckCircle2 size={24} className="mx-auto mb-2 text-emerald-500 opacity-60" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">All Stock Levels Healthy</p>
                <p className="text-[10px] text-slate-400">No items below reorder threshold</p>
              </div>
            )}
          </div>
        )}

        {/* Locations Tab */}
        {activeTab === "Locations" && (
          <div className="space-y-3">
            {locationsData.map((loc, idx) => (
              <div key={idx} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md transition-all group">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Warehouse size={16} className="text-maroon-800 dark:text-rose-400" />
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{loc.name}</p>
                  </div>
                  <p className="text-xs font-black text-maroon-800 dark:text-rose-400 font-mono">{loc.value}</p>
                </div>
                <div className="flex items-center justify-between text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                  <span>Total Stock: <strong className="text-slate-800 dark:text-slate-200">{loc.qty}</strong></span>
                  <span>Items: <strong className="text-slate-800 dark:text-slate-200">{loc.itemsCount} SKUs</strong></span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-emerald-500 rounded-full transition-all duration-1000"
                    style={{ width: `${loc.capacity}%` }}
                  ></div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
