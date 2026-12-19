import { adminError, ADMIN_API, publisherToken, RequestError } from "./library-http.mjs";

async function checkPublisher(request, env, fetchAccount) {
  if (!env.MEDSTEP_PUBLISHER_UID) throw new RequestError(403, "لم تُفعّل صلاحية النشر في هذه النسخة بعد.");
  const token = publisherToken(request.headers.get("Authorization"));
  const url = new URL("https://identitytoolkit.googleapis.com/v1/accounts:lookup");
  url.searchParams.set("key", env.MEDSTEP_FIREBASE_WEB_KEY);
  const response = await fetchAccount(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken: token }),
    redirect: "manual"
  });
  if (response.status === 400 || response.status === 401) {
    throw new RequestError(401, "انتهت جلسة الدخول. سجّل الدخول مجددًا.");
  }
  if (!response.ok) throw new Error("Firebase Authentication is unavailable");
  const { users } = await response.json();
  const user = users?.length === 1 ? users[0] : null;
  if (user?.localId !== env.MEDSTEP_PUBLISHER_UID || user.emailVerified !== true || user.disabled === true) {
    throw new RequestError(403, "تحتاج إلى حساب مؤكّد لديه صلاحية النشر.");
  }
}

function privateResponse(response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(response.body, { status: response.status, headers });
}

export async function routeStagingLibrary(request, env, fetchAccount = fetch) {
  const { pathname } = new URL(request.url);
  const isAdmin = pathname === ADMIN_API || pathname.startsWith(ADMIN_API + "/");
  if (!isAdmin && pathname !== "/library/catalog.json" && !pathname.startsWith("/library/files/")) {
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response(null, { status: 404 });
  }
  try {
    if (isAdmin) {
      await checkPublisher(request, env, fetchAccount);
      if (pathname === ADMIN_API && request.method === "HEAD") return privateResponse(new Response(null, { status: 204 }));
    }
    const headers = new Headers(request.headers);
    headers.delete("Authorization");
    headers.delete("Cookie");
    headers.delete("Cf-Access-Jwt-Assertion");
    const response = await env.MEDSTEP_LIBRARY.getByName("staging-library").fetch(new Request(request, { headers }));
    return privateResponse(response);
  } catch (error) {
    return privateResponse(isAdmin ? adminError(error) : new Response(null, { status: 503 }));
  }
}
