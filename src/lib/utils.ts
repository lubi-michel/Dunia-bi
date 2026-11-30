import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatNumber(value: unknown, maxDigits = 2): string {
  if (value === null || value === undefined) return "—";
  if (typeof value !== "number") return String(value);
  if (Number.isInteger(value)) return value.toLocaleString("fr-FR");
  return value.toLocaleString("fr-FR", { maximumFractionDigits: maxDigits });
}

export function formatDate(value: unknown): string {
  if (!value) return "—";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function shortId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export const DEFAULT_PALETTE = [
  "#6478F9",
  "#20BFA9",
  "#F9A620",
  "#E5484D",
  "#8E61E3",
  "#2E9BD6",
  "#C74E8E",
  "#5BA85A",
];

export const PALETTE_PRESETS: { name: string; colors: string[] }[] = [
  { name: "Indigo", colors: DEFAULT_PALETTE },
  { name: "Océan", colors: ["#2E9BD6", "#20BFA9", "#5BA85A", "#BFD45C", "#F9A620", "#E5654D", "#6478F9", "#8E61E3"] },
  { name: "Coucher de soleil", colors: ["#F9A620", "#E5654D", "#E5484D", "#C74E8E", "#8E61E3", "#6478F9", "#2E9BD6", "#20BFA9"] },
  { name: "Monochrome", colors: ["#6478F9", "#8795C8", "#A9B4DC", "#4A5FE0", "#2C3A99", "#C6CDEB", "#3D4A7A", "#566099"] },
];
