"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { erpModules } from "@/components/erp/nav";

export function RoutePrefetcher() {
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Extract all unique routes from erpModules
    const allRoutes: string[] = [];
    const extract = (items: any[]) => {
      for (const item of items) {
        if (item.href && item.href.startsWith("/") && !allRoutes.includes(item.href)) {
          allRoutes.push(item.href);
        }
        if (item.submenu) extract(item.submenu);
      }
    };
    extract(erpModules);

    // Warm and prefetch all routes in background when online
    if (navigator.onLine) {
      let idx = 0;
      const interval = setInterval(() => {
        if (idx >= allRoutes.length || !navigator.onLine) {
          clearInterval(interval);
          return;
        }
        const route = allRoutes[idx];
        try {
          router.prefetch(route);
          fetch(route, { headers: { RSC: "1" } }).catch(() => {});
        } catch {}
        idx++;
      }, 150);

      return () => clearInterval(interval);
    }
  }, [router]);

  return null;
}
