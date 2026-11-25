export type Role =
  | "student"
  | "finance_admin"
  | "academic_admin"
  | "operator";

/**
  * Context of an authenticated user. ALL services receive Ctx and
  * MUST filter queries by ctx.institutionId. Never take
  * institutionId from user input (body, query, form).
 */
export type Ctx = {
  institutionId: string;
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
