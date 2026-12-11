import { fail, ok } from "@/lib/api";
import { getDocumentById, updateDocument, deleteDocument } from "@/lib/firestore/genericRepository";
import bcrypt from "bcryptjs";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getDocumentById("users", params.id);
    if (!user) return fail("User not found", 404);
    const { password, ...sanitized } = user;
    return ok(sanitized);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const body = await req.json();
    const { name, username, email, role, financialYear, permissions, password } = body;

    const existing = await getDocumentById("users", params.id);
    if (!existing) return fail("User not found", 404);

    const updatePayload: any = {
      name: name ?? existing.name,
      username: username ?? existing.username,
      email: email ?? existing.email,
      role: role ?? existing.role,
      financialYear: financialYear ?? existing.financialYear,
      permissions: Array.isArray(permissions) ? permissions : (existing.permissions || []),
      updatedAt: new Date().toISOString()
    };

    if (password && password.trim().length > 0) {
      updatePayload.password = await bcrypt.hash(password, 10);
    }

    await updateDocument("users", params.id, updatePayload);
    const updated = await getDocumentById("users", params.id);
    const { password: _, ...sanitized } = updated || {};
    return ok(sanitized);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const existing = await getDocumentById("users", params.id);
    if (!existing) return fail("User not found", 404);

    if (existing.username === "admin" || existing.role === "superadmin") {
      return fail("Cannot delete default Super Admin account");
    }

    await deleteDocument("users", params.id);
    return ok({ deleted: true, id: params.id });
  } catch (e) {
    return fail((e as Error).message);
  }
}
