import type { Role } from "@/server/core";

export const HOME_BY_ROLE: Record<Role, string> = {
  student: "/student",
  finance_admin: "/finance",
  academic_admin: "/academic",
  operator: "/operator",
};

export const ROLE_LABEL: Record<Role, string> = {
  student: "Mahasiswa",
  finance_admin: "Admin Keuangan",
  academic_admin: "Admin Akademik",
  operator: "Operator Kampus",
};
