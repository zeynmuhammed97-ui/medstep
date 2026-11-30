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

      const result = await env.AI.run(
        "@cf/google/gemma-4-26b-a4b-it",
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
