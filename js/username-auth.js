// Shared by the portal and the standalone game. Email lookup happens inside the Edge Function.
export async function requestUsernameSession(config, username, password) {
  const response = await fetch(config.url + "/functions/v1/sign-in-with-username", {
    method: "POST",
    headers: { apikey: config.key, "Content-Type": "application/json" },
    body: JSON.stringify({ username: username.trim(), password }),
    cache: "no-store",
  });
  if (!response.ok) {
    let code = "login_unavailable";
    if (response.status === 400 || response.status === 401) code = "invalid_credentials";
    if (response.status === 429) code = "over_request_rate_limit";
    throw Object.assign(new Error(code), { code });
  }
  const { access_token, refresh_token } = await response.json();
  if (!access_token || !refresh_token || typeof access_token !== "string" || typeof refresh_token !== "string") {
    throw new Error("Invalid sign-in response");
  }
  return { access_token, refresh_token };
}

// Auth can wrap a profile uniqueness violation as a generic signup error.
// Check only the public player name before giving more specific feedback.
export async function usernameConflict(config, username, error) {
  if (error?.code !== "unexpected_failure" && error?.status !== 500) return false;
  const name = username.trim();
  const exactName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const url = new URL("/rest/v1/profiles", config.url);
  url.search = new URLSearchParams({ select: "username", username: "imatch.^" + exactName + "$", limit: "1" });
  try {
    const response = await fetch(url, { headers: { apikey: config.key } });
    return response.ok && (await response.json()).length === 1;
  } catch { return false; }
}
