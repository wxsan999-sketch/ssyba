interface Configuration {
  url: string
  publicKey: string
  serverKey: string
  extraOrigins: string[]
}

function originAllowed(origin: string, extraOrigins: string[]) {
  if (origin === "https://wxsan999-sketch.github.io" || extraOrigins.includes(origin)) return true
  if (origin === "tauri://localhost") return true
  try {
    const url = new URL(origin)
    return url.origin === origin && ["http:", "https:"].includes(url.protocol)
      && ["localhost", "127.0.0.1", "[::1]", "tauri.localhost"].includes(url.hostname)
  } catch {
    return false
  }
}

// Read the streamed length too, since requests may omit Content-Length.
async function credentials(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null
  const limit = 16384
  if (!request.body || Number(request.headers.get("content-length")) > limit) return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let bytes = 0
  let text = ""
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) {
        await reader.cancel()
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
    const body = JSON.parse(text + decoder.decode())
    if (typeof body?.username !== "string" || typeof body?.password !== "string") return null
    const username = body.username.trim()
    if (!username || username.length > 256 || !body.password || body.password.length > 4096) return null
    return { username, password: body.password as string }
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

async function sourceHash(headers: Headers) {
  // Use the edge proxy's IP header / last appended forwarding hop. Missing or
  // malformed addresses share a bucket, and the name limit applies across IPs.
  const forwarded = headers.get("x-forwarded-for")?.split(",").pop()?.trim()
  const ip = (headers.get("cf-connecting-ip") || forwarded || "").trim().toLowerCase()
  const address = /^[a-f0-9:.]{2,45}$/.test(ip) ? ip : "unknown"
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("")
}

export function usernameSignIn(config: Configuration, requestUpstream: typeof fetch = fetch) {
  function upstream(path: string, key: string, body?: object) {
    const headers = new Headers({ apikey: key, "Content-Type": "application/json" })
    // Legacy keys are JWTs. The gateway reads new sb_* keys from apikey.
    if (!key.startsWith("sb_")) headers.set("Authorization", "Bearer " + key)
    return requestUpstream(config.url + path, {
      method: body === undefined ? "GET" : "POST", headers, redirect: "error",
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    })
  }

  return async function handle(request: Request): Promise<Response> {
    const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" })
    const reply = (status: number, data: object) => Response.json(data, { status, headers })
    const unavailable = () => reply(503, { error: "unavailable" })
    const invalid = () => reply(401, { error: "invalid_credentials" })
    const limited = (seconds: number) => {
      const retry = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60
      headers.set("Retry-After", String(retry))
      return reply(429, { error: "rate_limited", retry_after: retry })
    }

    const origin = request.headers.get("Origin")
    if (origin && !originAllowed(origin, config.extraOrigins)) return reply(403, { error: "invalid_origin" })
    if (origin) headers.set("Access-Control-Allow-Origin", origin)
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS")
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info")
    headers.set("Access-Control-Expose-Headers", "Retry-After")
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers })
    if (request.method !== "POST") {
      headers.set("Allow", "POST, OPTIONS")
      return reply(405, { error: "invalid_request" })
    }
    const login = await credentials(request)
    if (!login) return reply(400, { error: "invalid_request" })
    if (!config.url || !config.serverKey || !config.publicKey) return unavailable()
    try {
      const quota = await upstream("/rest/v1/rpc/ssyba_begin_username_signin", config.serverKey, {
        p_username: login.username, p_source: await sourceHash(request.headers),
      })
      if (!quota.ok) return unavailable()
      const decision = await quota.json()
      if (decision?.allowed === false) return limited(decision.retry_after)
      if (decision?.allowed !== true) return unavailable()
      const id = decision.user_id
      if (id !== null && (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))) return unavailable()

      // Keep the Auth request pattern the same for an unknown username.
      const lookupId = id ?? "00000000-0000-0000-0000-000000000000"
      const lookup = await upstream("/auth/v1/admin/users/" + lookupId, config.serverKey)
      if (!lookup.ok && lookup.status !== 404) return unavailable()
      const account = lookup.ok ? await lookup.json() : null
      const hasEmail = id !== null && account?.id === id && typeof account?.email === "string" && account.email !== ""
      const email = hasEmail ? account.email : crypto.randomUUID() + "@sea-farm.invalid"

      // Password verification, bans, email confirmation and session issuance
      // all go through the normal Auth password grant with the public key.
      const auth = await upstream("/auth/v1/token?grant_type=password", config.publicKey, {
        email, password: login.password,
      })
      if (auth.status === 429) return limited(Number(auth.headers.get("Retry-After")))
      if (!auth.ok) {
        const details = await auth.json().catch(() => null)
        const credentialErrors = ["invalid_credentials", "email_not_confirmed", "user_banned", "user_not_found"]
        return credentialErrors.includes(details?.error_code || details?.code) ? invalid() : unavailable()
      }
      const session = await auth.json()
      if (!hasEmail || session?.user?.id !== id) return invalid()
      if (typeof session.access_token !== "string" || typeof session.refresh_token !== "string") return unavailable()
      return reply(200, { access_token: session.access_token, refresh_token: session.refresh_token })
    } catch {
      // Avoid logging credentials, Auth responses, tokens or resolved emails.
      return unavailable()
    }
  }
}
