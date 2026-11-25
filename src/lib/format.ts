const currencyFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

export const formatCurrency = (n: number) => currencyFormatter.format(n).replace(/\s/g, " ");

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

export const formatDate = (d: Date) => dateFormatter.format(d);
export const formatDateTime = (d: Date) => `${dateTimeFormatter.format(d)} WIB`;

/** "08:00:00" -> "08:00" */
export const formatTime = (t: string) => t.slice(0, 5);

export const WEEKDAY_LABEL: Record<string, string> = {
  monday: "Senin",
  tuesday: "Selasa",
  wednesday: "Rabu",
  thursday: "Kamis",
  friday: "Jumat",
  saturday: "Sabtu",
};
