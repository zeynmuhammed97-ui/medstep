export async function studentFile(auth, user, id, signal, file, method = file ? "PUT" : "GET", operationToken) {
  // Bound the entire operation, including auth, retries and the response body.
  const connection = new AbortController();
  const timeout = setTimeout(() => connection.abort(new Error("انتهت مهلة الاتصال بملفات الحساب. أعد المحاولة.")), 45000);
  const combined = AbortSignal.any([signal, connection.signal]);
  const requireSession = () => {
    combined.throwIfAborted();
    if (auth.currentUser?.uid !== user.uid) throw new Error("تغيّرت جلسة الحساب.");
  };
  const abortable = promise => {
    combined.throwIfAborted();
    return new Promise((resolve, reject) => {
      const cancel = () => reject(combined.reason);
      combined.addEventListener("abort", cancel, { once: true });
      Promise.resolve(promise).then(resolve, reject).finally(() => combined.removeEventListener("abort", cancel));
    });
  };
  async function send(forceRefresh) {
    requireSession();
    const token = await abortable(user.getIdToken(forceRefresh));
    requireSession();
    const headers = { Authorization: "Bearer " + token };
    if (file) headers["Content-Type"] = "application/pdf";
    if (operationToken) headers["X-MedStep-PDF-Operation"] = operationToken;
    return abortable(fetch("/api/student/files/" + encodeURIComponent(id), {
      method, headers, body: file, signal: combined, cache: "no-store"
    }));
  }
  try {
    let response = await send(false);
    if (response.status === 401) {
      await abortable(response.body?.cancel()).catch(() => {});
      requireSession();
      response = await send(true);
    }
    requireSession();
    if (method === "GET" && response.status === 404) return null;
    if (!response.ok) {
      const body = await abortable(response.json()).catch(() => null);
      requireSession();
      const error = new Error(body?.error || "تعذّر الوصول إلى ملف المحاضرة.");
      error.retryable = response.status >= 500 || response.status === 408 || response.status === 429;
      throw error;
    }
    const result = await abortable(method === "GET" ? response.blob() : response.json());
    requireSession();
    return result;
  } finally { clearTimeout(timeout); }
}
