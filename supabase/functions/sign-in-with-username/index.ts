import { usernameSignIn } from "./handler.ts"

function defaultKey(dictionary: string, legacy: string) {
  const raw = Deno.env.get(dictionary)
  if (raw) {
    const keys = JSON.parse(raw)
    const key = keys?.default ?? Object.values(keys ?? {})[0]
    if (typeof key === "string" && key) return key
  }
  return Deno.env.get(legacy) ?? ""
}

Deno.serve(usernameSignIn({
  url: (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, ""),
  serverKey: defaultKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY"),
  publicKey: defaultKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"),
  extraOrigins: (Deno.env.get("USERNAME_LOGIN_ORIGINS") ?? "").split(",").map(s => s.trim()).filter(Boolean),
}))
