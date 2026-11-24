import type { Role } from "@/server/core";

export const HOME_BY_ROLE: Record<Role, string> = {
  mahasiswa: "/mahasiswa",
  admin_keuangan: "/keuangan",
  admin_akademik: "/akademik",
  operator: "/operator",
};

export const ROLE_LABEL: Record<Role, string> = {
  mahasiswa: "Mahasiswa",
  admin_keuangan: "Admin Keuangan",
  admin_akademik: "Admin Akademik",
  operator: "Operator Kampus",
};
