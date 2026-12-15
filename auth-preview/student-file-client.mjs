export async function studentFile(auth, user, id, signal, file) {
  const token = await user.getIdToken();
  if (auth.currentUser?.uid !== user.uid) throw new Error("تغيّرت جلسة الحساب.");
  const headers = { Authorization: "Bearer " + token };
  if (file) headers["Content-Type"] = "application/pdf";
  const response = await fetch("/api/student/files/" + encodeURIComponent(id), {
    method: file ? "PUT" : "GET", headers, body: file, signal, cache: "no-store"
  });
  if (auth.currentUser?.uid !== user.uid) throw new Error("تغيّرت جلسة الحساب.");
  if (!file && response.status === 404) return null;
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || "تعذّر الوصول إلى ملف المحاضرة.");
  }
  return file ? response.json() : response.blob();
}
