import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ADMIN_CONFIG } from "../config.js";

export const supabase = createClient(ADMIN_CONFIG.SUPABASE_URL, ADMIN_CONFIG.SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});
