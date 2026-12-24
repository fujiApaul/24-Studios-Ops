import { createClient } from "@supabase/supabase-js";
import type {
  Database,
  Tables,
  TablesInsert,
  TablesUpdate,
} from "@/lib/database.types";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseUrl.trim()) {
  throw new Error(
    "Missing VITE_SUPABASE_URL environment variable. Add it to your .env.local file and restart the dev server."
  );
}

if (!supabaseAnonKey || !supabaseAnonKey.trim()) {
  throw new Error(
    "Missing VITE_SUPABASE_ANON_KEY environment variable. Add it to your .env.local file and restart the dev server."
  );
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey);

export type { Database, Tables, TablesInsert, TablesUpdate };

export type Profile = Tables<"profiles">;
export type StudioSettings = Tables<"studio_settings">;
export type UserRole = "admin" | "staff";
export type StaffDirectoryEntry =
  Database["public"]["Functions"]["get_staff_directory"]["Returns"][number];

export function isAdminRole(role: string | null | undefined): role is "admin" {
  return role === "admin";
}

export function getDefaultRouteForRole(role: string | null | undefined): string {
  return isAdminRole(role) ? "/dashboard" : "/today";
}
