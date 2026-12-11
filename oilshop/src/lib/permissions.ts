/**
 * Granular User Permission Checker
 * Handles module access, individual report visibility, and edit/delete restrictions.
 */

export function isSuperOrAdmin(session: any): boolean {
  const role = String(session?.user?.role || "").toLowerCase();
  return role === "admin" || role === "superadmin" || role === "administrator";
}

export function canUserEdit(session: any): boolean {
  if (isSuperOrAdmin(session)) return true;
  const perms = session?.user?.permissions;
  if (!Array.isArray(perms)) return true; // default lenient if unspecified
  return perms.includes("can_edit") || perms.includes("edit");
}

export function canUserDelete(session: any): boolean {
  if (isSuperOrAdmin(session)) return true;
  const perms = session?.user?.permissions;
  if (!Array.isArray(perms)) return false; // delete is restricted by default unless granted
  return perms.includes("can_delete") || perms.includes("delete");
}

export function canUserAccessModule(session: any, moduleKey: string): boolean {
  if (isSuperOrAdmin(session)) return true;
  const perms = session?.user?.permissions;
  if (!Array.isArray(perms)) return true;
  return perms.includes(moduleKey);
}

export function canUserAccessReport(session: any, reportKey: string): boolean {
  if (isSuperOrAdmin(session)) return true;
  const perms = session?.user?.permissions;
  if (!Array.isArray(perms)) return true;
  // If specific report permission is present
  if (perms.includes(reportKey)) return true;
  // If generic "reports" is present and no granular report permissions were configured
  const hasGranularReportConfig = perms.some(p => p.startsWith("report_"));
  if (!hasGranularReportConfig && perms.includes("reports")) return true;
  return false;
}
