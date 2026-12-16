export async function studentFile(auth, user, id, signal, file) {
  const requireSession = () => {
    signal.throwIfAborted();
    if (auth.currentUser?.uid !== user.uid) throw new Error("تغيّرت جلسة الحساب.");
  };
  async function send(forceRefresh) {
    requireSession();
    const token = await user.getIdToken(forceRefresh);
    requireSession();
    const headers = { Authorization: "Bearer " + token };
    if (file) headers["Content-Type"] = "application/pdf";
    const connection = new AbortController();
    const abort = () => connection.abort(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => connection.abort(), 35000);
    try {
      return await fetch("/api/student/files/" + encodeURIComponent(id), {
        method: file ? "PUT" : "GET", headers, body: file, signal: connection.signal, cache: "no-store"
      });
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
  }

  let response = await send(false);
  if (response.status === 401) {
    await response.body?.cancel().catch(() => {});
    response = await send(true);
  }
  requireSession();
  if (!file && response.status === 404) return null;
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const error = new Error(body?.error || "تعذّر الوصول إلى ملف المحاضرة.");
    error.retryable = response.status >= 500 || response.status === 408 || response.status === 429;
    throw error;
  }
  return file ? response.json() : response.blob();
}
