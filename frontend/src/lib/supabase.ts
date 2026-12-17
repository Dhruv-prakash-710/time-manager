import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

export const AUTH_MODE = process.env.NEXT_PUBLIC_AUTH_MODE || "local";

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (AUTH_MODE !== "supabase" || !supabaseUrl || !supabaseAnonKey) {
    return null;
  }
  if (!client) {
    client = createClient(supabaseUrl, supabaseAnonKey);
  }
  return client;
}
