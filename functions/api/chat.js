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
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 12) {
      return Response.json({ error: "Invalid conversation." }, { status: 400 });
    }
    const lastUserMessage = String(messages[messages.length - 1]?.text || "").trim();
    if (!lastUserMessage) return Response.json({ error: "Empty message" }, { status: 400 });
    if (lastUserMessage.length > 4_000) {
      return Response.json({ error: "Message is too long." }, { status: 413 });
    }

    const origin = new URL(request.url).origin;
    const dataRoomOrigin = env.ENVIRONMENT === "staging"
      ? "https://westminster-hoa-data-room-staging.westminster-hoa.workers.dev"
      : "https://data.westminsterhoa.com";
    const terms = queryTerms(lastUserMessage);
    const [docsRes, repoRes, financialsRes] = await Promise.all([
      env.ASSETS.fetch(new Request(`${origin}/search.json`)),
      env.DATA_ROOM.fetch(new Request(`${dataRoomOrigin}/repo_index.json`)),
      env.ASSETS.fetch(new Request(`${origin}/financials_live.json`))
    ]);
    if (!docsRes.ok || !repoRes.ok) {
      console.error(JSON.stringify({
        message: "Search index request failed",
        portal: docsRes.status,
        archive: repoRes.status
      }));
      return Response.json(
        { error: "The public HOA search indexes are temporarily unavailable." },
        { status: 503 }
      );
    }

    const candidates = await buildCandidates({
      origin,
      dataRoomOrigin,
      docsRes,
      repoRes,
      financialsRes
    });
    const topMatches = candidates
      .map(item => ({ ...item, score: relevanceScore(item, terms) }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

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
Use only facts present in the public excerpts below. When the excerpts support an answer, explain it naturally in 2-4 short paragraphs.
For web answers, cite the most relevant source directly in the sentence that uses it.
If the question is ambiguous, state the likely interpretation and ask one brief follow-up question.
If the excerpts do not contain the answer, say that plainly and mention the closest public sources without guessing.
Never request private information, expose credentials, invent policy, or infer details not present.
${channel === "alexa" ? "Respond for speech in no more than 50 words. Do not use Markdown, URLs, tables, or symbols." : ""}

Context:
${contextText || "No matching public HOA records were found."}`;
    const conversation = messages.map(message => {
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
      const text = aiResponseText(result);
      if (text) {
        return Response.json(
          { text: channel === "alexa" ? toAlexaSpeech(text) : text },
          { headers: { "Cache-Control": "no-store", "X-Assistant-Mode": "ai" } }
        );
      }
    } catch (error) {
      console.error(JSON.stringify({ message: "Workers AI request failed", error: String(error) }));
    }

    return searchResponse(topMatches, channel);
  } catch (error) {
    console.error(JSON.stringify({ message: "Chat request failed", error: String(error) }));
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

const STOP_WORDS = new Set([
  "about", "after", "also", "and", "are", "can", "could", "does", "for",
  "from", "have", "how", "into", "its", "our", "please", "should", "some",
  "that", "the", "their", "there", "these", "they", "this", "those", "want",
  "was", "what", "when", "where", "which", "who", "will", "with", "would",
  "you", "your"
]);

function queryTerms(query) {
  return [...new Set(query.toLowerCase()
    .split(/\W+/)
    .filter(word => word.length > 2 && !STOP_WORDS.has(word)))];
}

function relevanceScore(item, terms) {
  const title = item.title.toLowerCase();
  const text = item.text.toLowerCase();
  return terms.reduce((score, term) => {
    const titleHits = title.split(term).length - 1;
    const textHits = Math.min(text.split(term).length - 1, 3);
    return score + (titleHits * 5) + (textHits * 2);
  }, 0);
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

async function buildCandidates({ origin, dataRoomOrigin, docsRes, repoRes, financialsRes }) {
  const candidates = [];
  const docsData = await docsRes.json();
  if (!Array.isArray(docsData.items)) throw new Error("Invalid portal search index.");
  for (const doc of docsData.items) {
    candidates.push({
      source: "Public Page",
      title: doc.title,
      url: `${origin}/${doc.location}`,
      text: doc.text || ""
    });
  }

  const repoData = await repoRes.json();
  if (!Array.isArray(repoData.files)) throw new Error("Invalid Data Room search index.");
  for (const file of repoData.files) {
    candidates.push({
      source: "Public Document",
      title: file.title,
      url: new URL(file.url, dataRoomOrigin).href,
      text: file.text || ""
    });
  }

  if (financialsRes.ok) {
    const financials = await financialsRes.json().catch(error => {
      console.error(JSON.stringify({ message: "Invalid public financial snapshot", error: String(error) }));
      return null;
    });
    if (financials) {
      candidates.push({
        source: "Public Financial Snapshot",
        title: `Public HOA Financial Snapshot ${financials.as_of_date || ""}`.trim(),
        url: `${origin}/financials_live.json`,
        text: JSON.stringify(financials)
      });
    }
  }
  return candidates;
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
  if (!env.ASSISTANT_USAGE) {
    console.error(JSON.stringify({ message: "AI usage guard unavailable" }));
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
  const clientKey = `ai:client:${minute}:${clientHash}`;
  const [dailyValue, clientValue] = await Promise.all([
    env.ASSISTANT_USAGE.get(dailyKey),
    env.ASSISTANT_USAGE.get(clientKey)
  ]);
  const dailyCount = Number(dailyValue || 0);
  const clientCount = Number(clientValue || 0);
  if (dailyCount >= dailyLimit || clientCount >= clientLimit) {
    console.warn(JSON.stringify({
      message: "AI usage cap reached",
      dailyCount,
      dailyLimit,
      clientCount,
      clientLimit
    }));
    return false;
  }
  await Promise.all([
    env.ASSISTANT_USAGE.put(dailyKey, String(dailyCount + 1), { expirationTtl: 172_800 }),
    env.ASSISTANT_USAGE.put(clientKey, String(clientCount + 1), { expirationTtl: 120 })
  ]);
  const ratio = (dailyCount + 1) / dailyLimit;
  if ([0.7, 0.85, 1].some(threshold => ratio >= threshold && dailyCount / dailyLimit < threshold)) {
    console.warn(JSON.stringify({
      message: "AI daily usage threshold crossed",
      threshold: ratio >= 1 ? 1 : ratio >= 0.85 ? 0.85 : 0.7,
      dailyCount: dailyCount + 1,
      dailyLimit
    }));
  }
  return true;
}

function positiveInt(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}
