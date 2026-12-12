import { buildAssistantMessages, normalizeAssistantRequest } from "./assistant/router.js";
import { runAI } from "./ai/provider.js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json; charset=utf-8"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders
  });
}

async function handleDiagnosticUpload(request, env) {
  if (!env.DIAGNOSTICS) {
    return json({ success: false, error: "تخزين التشخيص غير مربوط بعد." }, 503);
  }
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > 50000) {
    return json({ success: false, error: "حجم تقرير التشخيص أكبر من الحد المسموح." }, 413);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, error: "بيانات التقرير غير صالحة." }, 400);
  }

  const details = Array.isArray(body.itemDetails) ? body.itemDetails.slice(0, 250) : [];
  if (!details.length) {
    return json({ success: false, error: "لا توجد بيانات عناصر PDF لإرسالها." }, 400);
  }

  // Store only the selected PDF.js glyph geometry; never accept lecture text or PDF files.
  const report = {
    pageNumber: Math.max(1, Math.floor(Number(body.pageNumber) || 1)),
    pageCount: Math.max(1, Math.floor(Number(body.pageCount) || 1)),
    itemCount: Math.max(0, Math.floor(Number(body.itemCount) || 0)),
    itemDetails: details.map(item => ({
      n: Number(item.n) || 0,
      str: String(item.str || "").slice(0, 120),
      dir: String(item.dir || "").slice(0, 8),
      x: Number(item.x) || 0,
      y: Number(item.y) || 0,
      width: Number(item.width) || 0,
      height: Number(item.height) || 0,
      fontName: String(item.fontName || "").slice(0, 80),
      hasEOL: Boolean(item.hasEOL)
    })),
    createdAt: new Date().toISOString()
  };

  const serialized = JSON.stringify(report);
  if (serialized.length > 45000) {
    return json({ success: false, error: "تقرير التشخيص كبير جداً. قلّل عدد العناصر." }, 413);
  }

  const token = crypto.randomUUID();
  await env.DIAGNOSTICS.put("report:" + token, serialized, { expirationTtl: 600 });
  await env.DIAGNOSTICS.put("latest", token, { expirationTtl: 600 });
  let github = { success: false, error: "GitHub token is not configured." };
  try {
    github = await uploadDiagnosticToGitHub(report, env);
  } catch (error) {
    console.error("GitHub diagnostic upload error:", error?.message);
    github = { success: false, error: "GitHub upload could not be completed." };
  }
  const reportUrl = new URL("/diagnostics/" + token, request.url).toString();
  return json({
    success: true,
    reportUrl,
    expiresInSeconds: 600,
    githubSaved: github.success,
    githubUrl: github.url || null,
    githubError: github.success ? null : github.error
  });
}

async function uploadDiagnosticToGitHub(report, env) {
  if (!env.GITHUB_TOKEN) {
    return { success: false, error: "GitHub token is not configured." };
  }

  const owner = "zeynmuhammed97-ui";
  const repo = "medstep-diagnostics";
  const path = "diagnostics/latest.json";
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
  const headers = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "MedStep-Diagnostics",
    "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json"
  };

  let existingSha = null;
  const current = await fetch(apiUrl, { headers });
  if (current.ok) {
    const currentFile = await current.json();
    existingSha = currentFile.sha || null;
  } else if (current.status !== 404) {
    return { success: false, error: `GitHub read failed (${current.status}).` };
  }

  const bytes = new TextEncoder().encode(JSON.stringify(report, null, 2));
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }

  const payload = {
    message: "Update latest MedStep diagnostic report",
    content: btoa(binary)
  };
  if (existingSha) payload.sha = existingSha;

  const saved = await fetch(apiUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify(payload)
  });

  if (!saved.ok) {
    const detail = await saved.text();
    console.error("GitHub diagnostic save failed:", saved.status, detail.slice(0, 500));
    return { success: false, error: `GitHub save failed (${saved.status}).` };
  }

  return {
    success: true,
    url: `https://github.com/${owner}/${repo}/blob/main/${path}`
  };
}

async function handleDiagnosticRead(token, env) {
  if (!env.DIAGNOSTICS) {
    return json({ success: false, error: "تخزين التشخيص غير مربوط بعد." }, 503);
  }
  if (!/^[0-9a-f-]{36}$/i.test(token)) {
    return json({ success: false, error: "رابط التقرير غير صالح." }, 400);
  }
  const stored = await env.DIAGNOSTICS.get("report:" + token);
  if (!stored) {
    return json({ success: false, error: "انتهت صلاحية التقرير أو لم يعد موجوداً." }, 404);
  }
  return json({ success: true, report: JSON.parse(stored) });
}


function extractAssistantText(result) {
  const messageContent = result?.choices?.[0]?.message?.content;
  if (typeof messageContent === "string") return messageContent.trim();
  if (Array.isArray(messageContent)) {
    return messageContent
      .filter(part => part && (part.type === "text" || typeof part.text === "string"))
      .map(part => String(part.text || ""))
      .join("\n")
      .trim();
  }
  if (typeof result?.response === "string") return result.response.trim();
  return "";
}

function getAssistantResponseDiagnostics(result) {
  const choice = result?.choices?.[0];
  const message = choice?.message;
  const content = message?.content;
  return {
    topLevelKeys: result && typeof result === "object" ? Object.keys(result).slice(0, 20) : [],
    choicesCount: Array.isArray(result?.choices) ? result.choices.length : null,
    messageKeys: message && typeof message === "object" ? Object.keys(message).slice(0, 20) : [],
    contentType: Array.isArray(content) ? "array" : typeof content,
    contentLength: typeof content === "string" ? content.length :
      Array.isArray(content) ? content.reduce((sum, part) => sum + String(part?.text || "").length, 0) : 0,
    finishReason: choice?.finish_reason || null,
    stopReason: choice?.stop_reason || result?.stop_reason || null,
    usage: result?.usage ? {
      promptTokens: result.usage.prompt_tokens ?? null,
      completionTokens: result.usage.completion_tokens ?? null,
      totalTokens: result.usage.total_tokens ?? null
    } : null
  };
}

async function readJsonBodyLimited(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return { invalid: true };
  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      try { await reader.cancel(); } catch {}
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { body: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { invalid: true };
  }
}

async function handleAssistantRequest(request, env) {
  const maxBodyBytes = 24000;
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > maxBodyBytes) {
    return json({ success: false, error: "حجم الطلب أكبر من الحد الآمن. قُسّم المحتوى تلقائياً؛ أعد المحاولة." }, 413);
  }

  // Enforce the same limit while streaming, including requests without
  // Content-Length. This prevents oversized bodies from bypassing the header check.
  const parsed = await readJsonBodyLimited(request, maxBodyBytes);
  if (parsed.tooLarge) {
    return json({ success: false, error: "حجم الطلب أكبر من الحد الآمن. قُسّم المحتوى تلقائياً؛ أعد المحاولة." }, 413);
  }
  if (parsed.invalid) {
    return json({ success: false, error: "صيغة الطلب غير صالحة." }, 400);
  }
  const body = parsed.body;

  const assistantInput = normalizeAssistantRequest(body);
  if (!assistantInput.question) {
    return json({ success: false, error: "اكتب سؤالك أولاً." }, 400);
  }
  if (!env.AI && !env.GROQ_API_KEY) {
    return json({ success: false, error: "خدمة الذكاء الاصطناعي غير متاحة حالياً." }, 503);
  }
  const messages = buildAssistantMessages(assistantInput);

  try {
    const result = await runAI(env, "assistant", {
      messages,
      max_completion_tokens: 2600,
      temperature: 0.25,
      chat_template_kwargs: { enable_thinking: false }
    });
    const answer = extractAssistantText(result);
    if (!answer) {
      // Log response metadata only. Never log the lecture text, prompt, or generated content.
      console.warn("MedStep assistant returned empty content:", JSON.stringify(getAssistantResponseDiagnostics(result)));
      return json({ success: false, error: "لم تصل إجابة واضحة من المساعد. حاول بصياغة أخرى." }, 502);
    }
    return json({ success: true, answer: answer.slice(0, 12000) });
  } catch (error) {
    const rawMessage = String(error?.message || error?.cause?.message || "Unknown Workers AI error");
    // Expose a short provider diagnostic to the caller while filtering likely secrets.
    const diagnostic = rawMessage
      .replace(/(?:Bearer\\s+)[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
      .replace(/https?:\/\/[^\s]+/gi, "[URL redacted]")
      .replace(/[\r\n\t]+/g, " ")
      .slice(0, 320);
    console.error("MedStep assistant error:", error?.name, diagnostic);
    return json({
      success: false,
      error: "تعذّر الحصول على إجابة حالياً. السبب التقني: " + diagnostic
    }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return json({
        success: true,
        service: "MedStep Quiz Generator",
        status: "ready"
      });
    }

    if (request.method === "POST" && url.pathname === "/diagnostics") {
      try {
        return await handleDiagnosticUpload(request, env);
      } catch (error) {
        console.error("Diagnostic upload error:", error?.message);
        return json({ success: false, error: "تعذّر حفظ تقرير التشخيص." }, 500);
      }
    }

    if (request.method === "GET" && url.pathname === "/diagnostics/status") {
      return json({
        success: true,
        diagnosticsConfigured: Boolean(env.DIAGNOSTICS),
        githubTokenConfigured: Boolean(env.GITHUB_TOKEN)
      });
    }

    if (request.method === "GET" && url.pathname === "/diagnostics/latest") {
      try {
        if (!env.DIAGNOSTICS) {
          return json({ success: false, error: "تخزين التشخيص غير مربوط بعد." }, 503);
        }
        const latestToken = await env.DIAGNOSTICS.get("latest");
        if (!latestToken) {
          return json({ success: false, error: "لا يوجد تقرير تشخيص حديث." }, 404);
        }
        return await handleDiagnosticRead(latestToken, env);
      } catch (error) {
        console.error("Latest diagnostic read error:", error?.message);
        return json({ success: false, error: "تعذّرت قراءة آخر تقرير تشخيص." }, 500);
      }
    }

    const diagnosticMatch = url.pathname.match(/^\/diagnostics\/([^/]+)$/);
    if (request.method === "GET" && diagnosticMatch) {
      try {
        return await handleDiagnosticRead(diagnosticMatch[1], env);
      } catch (error) {
        console.error("Diagnostic read error:", error?.message);
        return json({ success: false, error: "تعذّر قراءة تقرير التشخيص." }, 500);
      }
    }

    if (request.method === "POST" && url.pathname === "/assistant") {
      return await handleAssistantRequest(request, env);
    }

    if (request.method !== "POST" || url.pathname !== "/generate") {
      return json({ success: false, error: "المسار غير صحيح" }, 404);
    }

    try {
      const body = await request.json();

      const lectureText = String(
        body.lectureText || body.text || body.content || ""
      ).trim();

      const count = Math.min(
        15,
        Math.max(1, Number(body.count || body.numQuestions || 5))
      );

      const subject = String(body.subject || "عام").slice(0, 100);
      const difficulty = String(body.difficulty || "متوسط").slice(0, 50);

      if (!lectureText || lectureText.length < 100) {
        return json({
          success: false,
          error: "نص المحاضرة قصير جداً أو غير موجود"
        }, 400);
      }

      if (lectureText.length > 30000) {
        return json({
          success: false,
          error: "النص طويل جداً. أرسل جزءاً أقصر من المحاضرة."
        }, 413);
      }

      if (!env.AI) {
        return json({
          success: false,
          error: "ربط Workers AI غير موجود"
        }, 500);
      }

      const prompt = `
أنت أستاذ جامعي متخصص في إعداد الاختبارات الطبية والتعليمية.

أنشئ ${count} أسئلة اختيار من متعدد اعتماداً حصراً على نص المحاضرة التالي.

المادة: ${subject}
مستوى الصعوبة: ${difficulty}

الشروط:
- اكتب الأسئلة باللغة العربية.
- اجعل لكل سؤال أربعة خيارات فقط.
- اجعل إجابة واحدة صحيحة.
- لا تضف معلومات غير موجودة في النص.
- نوّع بين الفهم والتذكر والتطبيق.
- لا تكرر الفكرة نفسها.
- أعد النتيجة بصيغة JSON صحيحة فقط، دون مقدمات أو Markdown.

البنية المطلوبة:
{
  "questions": [
    {
      "question": "نص السؤال",
      "options": ["الخيار الأول", "الخيار الثاني", "الخيار الثالث", "الخيار الرابع"],
      "correctAnswer": 0,
      "explanation": "تفسير مختصر للإجابة الصحيحة"
    }
  ]
}

correctAnswer هو رقم الخيار الصحيح ويبدأ من الصفر.

نص المحاضرة:
${lectureText}
`;

      const result = await runAI(env, "quiz",
        {
          messages: [
            {
              role: "system",
              content: "أعد JSON صحيحاً فقط، والتزم بمحتوى النص المقدم."
            },
            {
              role: "user",
              content: prompt
            }
          ],
          max_completion_tokens: 3000,
          temperature: 0.2,
          chat_template_kwargs: {
            enable_thinking: false
          }
        }
      );

      let output = result?.choices?.[0]?.message?.content || result?.response || "";
      output = output.replace(/```json|```/g, "").trim();

      const start = output.indexOf("{");
      const end = output.lastIndexOf("}");

      if (start === -1 || end === -1) {
        throw new Error("لم يتمكن النموذج من إنشاء JSON صالح");
      }

      const parsed = JSON.parse(output.slice(start, end + 1));

      if (!Array.isArray(parsed.questions) || !parsed.questions.length) {
        throw new Error("لم يتم العثور على أسئلة في النتيجة");
      }

      return json({
        success: true,
        questions: parsed.questions.slice(0, count)
      });

    } catch (error) {
      console.error("Quiz generation error:", error?.name, error?.message, error?.stack);
      return json({
        success: false,
        error: "تعذر توليد الاختبار حالياً. حاول مجدداً لاحقاً."
      }, 500);
    }
  }
};
