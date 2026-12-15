// Supabase Edge Function: secure server-side proxy to the Anthropic Messages API.
// Deploy:  supabase functions deploy evaluate-ielts
// Secret:  supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
// The browser sends a fully built { system, user } prompt; the API key never leaves the server.

const ALLOWED_MODELS = new Set([
  "claude-sonnet-5-5",
  "claude-opus-5-5",
  "claude-haiku-5-5",
]);
const DEFAULT_MODEL = "claude-sonnet-5-5";
const MAX_PROMPT_CHARS = 60_000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "ANTHROPIC_API_KEY is not configured" }, 500);

  let payload: { system?: unknown; user?: unknown; model?: unknown };
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const system = typeof payload.system === "string" ? payload.system : "";
  const user = typeof payload.user === "string" ? payload.user : "";
  if (!system || !user) return json({ error: "Both 'system' and 'user' are required" }, 400);
  if (system.length + user.length > MAX_PROMPT_CHARS) {
    return json({ error: "Prompt too large" }, 413);
  }

  const model =
    typeof payload.model === "string" && ALLOWED_MODELS.has(payload.model)
      ? payload.model
      : DEFAULT_MODEL;

  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });

  if (!upstream.ok) {
    const detail = await upstream.text();
    return json({ error: `Upstream error ${upstream.status}`, detail: detail.slice(0, 500) }, 502);
  }

  const data = (await upstream.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = (data.content ?? [])
    .filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("");

  return json({ text });
});
