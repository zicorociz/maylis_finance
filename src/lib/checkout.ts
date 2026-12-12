import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const checkoutSchema = z.object({ redirect_url: z.string().url() }).strict();

/** Asks the trusted `create-checkout` edge function for a hosted payment page. The browser
 * never sees a payment secret and never decides the plan: the plan only changes when the
 * verified payment webhook calls `grant_pro` in PostgreSQL. */
export async function createProCheckoutUrl(): Promise<string> {
  const { data, error } = await supabase.functions.invoke("create-checkout", { body: {} });
  if (error) throw error;
  const url = checkoutSchema.parse(data).redirect_url;
  if (new URL(url).protocol !== "https:") throw new Error("Checkout URL must use https");
  return url;
}
