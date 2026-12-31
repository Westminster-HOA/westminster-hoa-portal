import { logEvent } from "../../src/structured-log.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const rawBody = await request.text();
    if (rawBody.length > 32_768) {
      return Response.json({ error: "Request is too large." }, { status: 413 });
    }
    const body = JSON.parse(rawBody);
    const messages = body.messages;
    const channel = body.channel === "alexa" ? "alexa" : "web";
    if (!Array.isArray(messages) || messages.length < 1) {
      return Response.json({ error: "Invalid conversation." }, { status: 400 });
    }
    const recentMessages = messages.slice(-12);
    const lastUserMessage = String(messages[messages.length - 1]?.text || "").trim();
    if (!lastUserMessage) return Response.json({ error: "Empty message" }, { status: 400 });
    if (lastUserMessage.length > 4_000) {
      return Response.json({ error: "Message is too long." }, { status: 413 });
    }

    const searchRes = await env.RETRIEVAL.fetch(new Request(
      "https://retrieval.internal/search",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: lastUserMessage,
          limit: 6,
          profile: "chat",
          portalOrigin: new URL(request.url).origin
        })
      }
    ));
    if (!searchRes.ok) {
      logEvent("error", "chat.retrieval_failed", {
        service: "portal",
        status: searchRes.status
      });
      return Response.json(
        { error: "The public HOA search indexes are temporarily unavailable." },
        { status: 503 }
      );
    }
    const searchPayload = await searchRes.json();
    if (!Array.isArray(searchPayload.results) || !Array.isArray(searchPayload.terms)) {
      throw new Error("Invalid retrieval response.");
    }
    const topMatches = searchPayload.results;
    const terms = searchPayload.terms;
    const aggregation = topMatches.find(match => match.source === "Public Financial Aggregation");
    if (aggregation) {
      const financialReportsUrl = new URL(
        "/governance/financials/",
        request.url
      ).href;
      return Response.json(
        {
          text: channel === "alexa"
            ? toAlexaSpeech(aggregation.text)
            : `${aggregation.text}\n\n[View the financial reports](${financialReportsUrl}).`
        },
        {
          headers: {
            "Cache-Control": "no-store",
            "X-Assistant-Mode": "aggregation"
          }
        }
      );
    }

    if (!env.AI || env.AI_ENABLED !== "true") {
      return searchResponse(topMatches, channel);
    }
    const usageAllowed = await reserveAiUsage(request, env);
    if (!usageAllowed) {
      return searchResponse(topMatches, channel, "budget");
    }

    const contextText = topMatches
      .map(match => `[${match.source}] ${match.title} (${match.url})\n${bestExcerpt(match.text, terms, 1800)}`)
      .join("\n\n---\n\n");
    const systemPrompt = `You are the public Westminster at Crabapple HOA assistant.
Be warm, concise, and conversational. Answer the resident's actual question first, not with a list of search results.
Do not begin with "Based on public information," "According to public records," or similar boilerplate. Start with the answer or a direct clarification.
Use only facts present in the public excerpts below. When the excerpts support an answer, explain it naturally in 2-4 short paragraphs.
For web answers, cite the most relevant source directly in the sentence that uses it.
If the question is ambiguous, state the likely interpretation and ask one brief follow-up question.
If the excerpts do not contain the answer, say that plainly and mention the closest public sources without guessing.
Never request private information, expose credentials, invent policy, or infer details not present.
${channel === "alexa" ? "Respond for speech in no more than 50 words. Do not use Markdown, URLs, tables, or symbols." : ""}

Context:
${contextText || "No matching public HOA records were found."}`;
    const conversation = recentMessages.map(message => {
      const text = String(message?.text || "").trim();
      if (!text || text.length > 4_000) throw new Error("Invalid conversation message.");
      return { role: message.role === "ai" ? "assistant" : "user", content: text };
    });

    try {
      const result = await env.AI.run(env.AI_MODEL || "@cf/zai-org/glm-4.7-flash", {
        messages: [{ role: "system", content: systemPrompt }, ...conversation],
        max_tokens: channel === "alexa" ? 90 : 500,
        temperature: channel === "alexa" ? 0.2 : 0.3,
        chat_template_kwargs: { enable_thinking: false }
      });
      const text = normalizeAiResponse(aiResponseText(result));
      if (text) {
        return Response.json(
          { text: channel === "alexa" ? toAlexaSpeech(text) : text },
          { headers: { "Cache-Control": "no-store", "X-Assistant-Mode": "ai" } }
        );
      }
    } catch (error) {
      logEvent("warn", "chat.ai_failed", { service: "portal", error });
    }

    return searchResponse(topMatches, channel);
  } catch (error) {
    logEvent("error", "chat.request_failed", { service: "portal", error });
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
}

function aiResponseText(result) {
  const message = result?.choices?.[0]?.message?.content;
  const content = Array.isArray(message)
    ? message.map(part => part?.text || "").join("")
    : message;
  return String(result?.response || content || result?.choices?.[0]?.text || "").trim();
}

function normalizeAiResponse(value) {
  return value.replace(
    /^(?:Based on|According to) (?:the )?public(?:ly available)? (?:information|records|financial records|data|excerpts|sources)[,:]?\s*/i,
    ""
  );
}

function bestExcerpt(text, terms, maxLength) {
  if (text.length <= maxLength) return text;
  const lower = text.toLowerCase();
  const positions = terms
    .map(term => lower.indexOf(term))
    .filter(position => position >= 0);
  const start = positions.length ? Math.max(0, Math.min(...positions) - 300) : 0;
  return text.slice(start, start + maxLength);
}

function searchResponse(matches, channel, reason = "unavailable") {
  return Response.json(
    { text: formatSearchAnswer(matches, channel) },
    {
      headers: {
        "Cache-Control": "no-store",
        "X-Assistant-Mode": "search",
        "X-Assistant-Fallback": reason
      }
    }
  );
}

function formatSearchAnswer(matches, channel) {
  if (!matches.length) {
    const message = "I couldn't find a matching public HOA page, document, or financial snapshot.";
    return channel === "alexa" ? message : `${message}\n\nTry dues, ACC, pool, insurance, bylaws, plat maps, or financials.`;
  }
  if (channel === "alexa") {
    return toAlexaSpeech(`I found ${matches.length} relevant public HOA resources. The strongest matches are ${matches.slice(0, 3).map(match => match.title).join(", ")}.`);
  }
  return [
    "I found these public HOA resources:",
    ...matches.map((match, index) => `${index + 1}. [${match.title}](${match.url})`),
    "",
    "These results come directly from the public Westminster HOA site, Data Room, and authorized financial snapshot."
  ].join("\n");
}

function toAlexaSpeech(value) {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_`#>|~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function reserveAiUsage(request, env) {
  if (!env.RATE_LIMITER) {
    logEvent("error", "chat.rate_limiter_unavailable", { service: "portal" });
    return false;
  }
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const minute = now.toISOString().slice(0, 16);
  const dailyLimit = positiveInt(env.AI_DAILY_REQUEST_LIMIT, 500);
  const clientLimit = positiveInt(env.AI_CLIENT_REQUEST_LIMIT, 10);
  const dailyKey = `ai:daily:${day}`;
  const client = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(client.split(",")[0].trim()));
  const clientHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 24);
  const timestamp = now.getTime();
  const limiter = env.RATE_LIMITER.getByName("ai");
  const reservationResponse = await limiter.fetch("https://rate-limiter.internal/reserve", {
    method: "POST",
    body: JSON.stringify({
      now: timestamp,
      entries: [
        {
          key: dailyKey,
          window: day,
          limit: dailyLimit,
          expiresAt: timestamp + 172_800_000
        },
        {
          key: `ai:client:${clientHash}`,
          window: minute,
          limit: clientLimit,
          expiresAt: timestamp + 120_000
        }
      ]
    })
  });
  if (!reservationResponse.ok) throw new Error(`AI rate limiter failed: ${reservationResponse.status}`);
  const reservation = await reservationResponse.json();
  const [dailyCount = 0, clientCount = 0] = reservation.counts;
  if (!reservation.allowed) {
    logEvent("warn", "chat.ai_cap_reached", {
      service: "portal",
      dailyCount,
      dailyLimit,
      clientCount,
      clientLimit
    });
    return false;
  }
  const ratio = dailyCount / dailyLimit;
  if ([0.7, 0.85, 1].some(threshold => ratio >= threshold && (dailyCount - 1) / dailyLimit < threshold)) {
    logEvent("warn", "chat.ai_usage_threshold", {
      service: "portal",
      threshold: ratio >= 1 ? 1 : ratio >= 0.85 ? 0.85 : 0.7,
      dailyCount,
      dailyLimit
    });
  }
  return true;
}

function positiveInt(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}
