export type Role =
  | "mahasiswa"
  | "admin_keuangan"
  | "admin_akademik"
  | "operator";

/**
 * Konteks pengguna yang sudah terautentikasi. SEMUA service menerima Ctx dan
 * WAJIB memfilter query dengan ctx.institusiId. Jangan pernah mengambil
 * institusiId dari input pengguna (body, query, form).
 */
export type Ctx = {
  institusiId: string;
  userId: string;
  role: Role;
};

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function requireRole(ctx: Ctx, ...roles: Role[]) {
  if (!roles.includes(ctx.role)) {
    throw new AppError("forbidden", "Anda tidak memiliki akses ke fitur ini.", 403);
  }
}
