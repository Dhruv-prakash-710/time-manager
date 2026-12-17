import { NextResponse } from "next/server";

interface GeminiRequestBody {
  mode: "brain_dump" | "chat" | "breakdown";
  prompt: string;
  context?: string;
  categories?: string[];
  today?: string;
}

export async function GET() {
  const configured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
  return NextResponse.json({ configured });
}

export async function POST(req: Request) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({ configured: false, text: null }, { status: 200 });
  }

  let body: GeminiRequestBody;
  try {
    body = (await req.json()) as GeminiRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  let systemPrompt =
    "You are TEMPO AI, a concise personal productivity advisor. Never fabricate personal statistics; rely only on the user context provided.";

  if (body.mode === "brain_dump") {
    const cats = (body.categories || ["Study", "Assignment", "Project", "Work", "Meeting", "Personal", "Other"]).join(", ");
    systemPrompt =
      `You are TEMPO AI's Brain Dump parser. Extract concrete, actionable tasks from messy text. ` +
      `Today's date is ${body.today || new Date().toISOString().slice(0, 10)}. Available categories: ${cats}. ` +
      `Return ONLY a valid JSON array where each element has: ` +
      `{"title": string, "description": string|null, "priority": 1|3|4, "category_name": string, ` +
      `"suggested_deadline": "YYYY-MM-DD"|null, "estimated_minutes": number, "schedule_today": boolean, "reason": string}.`;
  } else if (body.mode === "breakdown") {
    systemPrompt =
      "Break the user's large task into 4 concrete, actionable steps separated by newlines. " +
      "Format each line strictly as: STEP_TITLE | MINUTES";
  }

  const userContent = body.context ? `User Context:\n${body.context}\n\nRequest:\n${body.prompt}` : body.prompt;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userContent }] }],
          generationConfig: { temperature: 0.2 },
        }),
      }
    );

    if (!res.ok) {
      return NextResponse.json({ configured: true, error: `Gemini HTTP ${res.status}`, text: null }, { status: 200 });
    }

    const data = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || "")
        .join("\n")
        .trim() || null;

    return NextResponse.json({ configured: true, text }, { status: 200 });
  } catch {
    return NextResponse.json({ configured: true, error: "Gemini network error", text: null }, { status: 200 });
  }
}
