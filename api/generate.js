// 허용 오리진: 운영 도메인, 로컬 개발(http://localhost:5173), Vercel 프리뷰(https://*.vercel.app)
const PRIMARY_ORIGIN = "https://eventai-pro.vercel.app";
const MAX_PROMPT_LENGTH = 12000;

function isAllowedOrigin(origin) {
  if (!origin) return false;
  const o = String(origin).trim();
  if (o === PRIMARY_ORIGIN) return true;
  // 로컬 개발 서버 (vite 기본 포트 5173 등)
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return true;
  // Vercel 프리뷰/배포 도메인
  if (/^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.vercel\.app$/i.test(o)) return true;
  return false;
}

export default async function handler(req, res) {
  const origin = req.headers?.origin;

  // CORS 헤더: 허용된 오리진만 그대로 반환, 그 외에는 운영 도메인으로 고정
  res.setHeader("Access-Control-Allow-Origin", isAllowedOrigin(origin) ? origin : PRIMARY_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Vary", "Origin");

  // 알 수 없는 오리진에서 온 요청 차단
  if (origin && !isAllowedOrigin(origin)) {
    return res.status(403).json({ error: "허용되지 않은 오리진입니다." });
  }

  // preflight 요청 처리
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // 입력 검증
  const body = typeof req.body === "string" ? safeParse(req.body) : req.body;
  const prompt = body?.prompt;

  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    return res.status(400).json({ error: "prompt는 비어 있지 않은 문자열이어야 합니다." });
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return res.status(400).json({ error: `prompt가 너무 깁니다. 최대 ${MAX_PROMPT_LENGTH.toLocaleString()}자까지 가능합니다.` });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "API 키가 설정되지 않았습니다. Vercel 환경변수를 확인하세요." });
  }

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 2000,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({ error: data.error?.message || "API 오류" });
    }

    return res.status(200).json({ text: data.content?.[0]?.text || "" });
  } catch (error) {
    return res.status(500).json({ error: "서버 오류: " + error.message });
  }
}

function safeParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
