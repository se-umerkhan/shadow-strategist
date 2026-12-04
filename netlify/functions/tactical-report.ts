
import { GoogleGenAI } from "@google/genai";

type NetlifyEvent = {
  httpMethod?: string;
  body?: string | null;
  headers?: Record<string, string | undefined>;
};

type TacticalReportRequest = {
  pieceName?: unknown;
  role?: unknown;
  square?: unknown;
  isAttacked?: unknown;
};

const jsonResponse = (statusCode: number, payload: Record<string, unknown>) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  },
  body: JSON.stringify(payload),
});

const cleanText = (
  value: unknown,
  fallback: string,
  maxLength: number
): string => {
  if (typeof value !== "string") return fallback;
  return value
    .replace(/[\r\n\u0000-\u001f]/g, " ")
    .trim()
    .slice(0, maxLength) || fallback;
};

export const handler = async (event: NetlifyEvent) => {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  // Basic browser-origin check, not a substitute for rate limiting.
  const requestOrigin = event.headers?.origin || event.headers?.Origin;

  const configuredOrigins = [
    process.env.URL,
    process.env.DEPLOY_PRIME_URL,
    "https://shadowstrategist.netlify.app",
  ].filter((value): value is string => Boolean(value));

  const allowedOrigins = new Set<string>();

  for (const value of configuredOrigins) {
    try {
      allowedOrigins.add(new URL(value).origin);
    } catch {
      // Ignore invalid optional URL values.
    }
  }

  let normalizedOrigin = "";

  try {
    normalizedOrigin = requestOrigin
      ? new URL(requestOrigin).origin
      : "";
  } catch {
    normalizedOrigin = "";
  }

  if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
    return jsonResponse(403, { error: "Request origin is not allowed." });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY is not configured.");
    return jsonResponse(500, { error: "AI service is not configured." });
  }

  const rawBody = event.body || "";

  if (rawBody.length > 4000) {
    return jsonResponse(413, { error: "Request is too large." });
  }

  let input: TacticalReportRequest;

  try {
    const parsed: unknown = JSON.parse(rawBody || "{}");

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse(400, { error: "Invalid request body." });
    }

    input = parsed as TacticalReportRequest;
  } catch {
    return jsonResponse(400, { error: "Invalid JSON request." });
  }

  const pieceName = cleanText(input.pieceName, "Unit", 80);
  const role = cleanText(input.role, "Unknown", 80);
  const square = cleanText(input.square, "", 2).toUpperCase();

  if (
    !/^[A-H][1-8]$/.test(square) ||
    typeof input.isAttacked !== "boolean"
  ) {
    return jsonResponse(400, {
      error: "Invalid tactical analysis request.",
    });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const result = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: `Persona: ${pieceName}, role ${role}. Context: Chess board square ${square}. Status: ${input.isAttacked ? "UNDER ATTACK" : "SAFE"}. Action: One very concise cyberpunk report. No special characters like asterisks or hashtags.`,
    });

    const text = result.text?.trim();

    if (!text) {
      console.error("Gemini returned an empty tactical report.");
      return jsonResponse(502, {
        error: "AI service returned an empty response.",
      });
    }

    return jsonResponse(200, { text });
  } catch (error) {
    console.error("Gemini tactical report failed:", error);

    return jsonResponse(502, {
      error: "AI tactical analysis is temporarily unavailable.",
    });
  }
};
