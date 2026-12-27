// functions/api/chat.js
export async function onRequestPost(context) {
  const { request, env } = context;
  try {
    const body = await request.json();
    const messages = body.messages || [];
    const lastUserMessage = messages[messages.length - 1]?.text || "";
    if (!lastUserMessage) {
      return Response.json({ error: "Empty message" }, { status: 400 });
    }

    const origin = new URL(request.url).origin;
    const terms = lastUserMessage.toLowerCase().split(/\W+/).filter(w => w.length > 2);

    const [docsRes, repoRes] = await Promise.all([
      env.ASSETS.fetch(new Request(`${origin}/search.json`)),
      env.DATA_ROOM.fetch(new Request("https://data.westminsterhoa.com/repo_index.json"))
    ]);
    if (!docsRes.ok || !repoRes.ok) {
      console.error("Search index request failed:", { portal: docsRes.status, archive: repoRes.status });
      return Response.json({ error: "The search indexes are temporarily unavailable. Please try again shortly." }, { status: 503 });
    }

    const candidates = [];
    if (docsRes?.ok) {
      const docsData = await docsRes.json();
      if (!Array.isArray(docsData.items)) throw new Error("Invalid portal search index.");
      for (const doc of docsData.items) {
        candidates.push({
          source: "Documentation Page",
          title: doc.title,
          url: `${origin}/${doc.location}`,
          text: doc.text || ""
        });
      }
    }
    if (repoRes?.ok) {
      const repoData = await repoRes.json();
      if (!Array.isArray(repoData.files)) throw new Error("Invalid Data Room search index.");
      for (const file of repoData.files) {
        candidates.push({
          source: "Shared Repository File",
          title: file.title,
          url: new URL(file.url, "https://data.westminsterhoa.com").href,
          text: file.text || ""
        });
      }
    }

    const topMatches = candidates
      .map(item => {
        const haystack = `${item.title} ${item.text}`.toLowerCase();
        const score = terms.reduce((acc, term) => acc + (haystack.includes(term) ? 1 : 0), 0);
        return { ...item, score };
      })
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const combinedContext = topMatches
      .map(m => `[${m.source}] ${m.title} (${m.url})\n${m.text.slice(0, 1500)}`)
      .join("\n\n---\n\n");

    const systemPrompt = `You are a helpful documentation and resource assistant for Westminster at Crabapple HOA.
Answer concisely using the excerpts below. Provide clickable Markdown links to relevant documentation pages or downloadable shared files when helpful. If the answer is not in the context, state that clearly.

Context:
${combinedContext || "No matching documentation or shared files found."}`;

    const geminiContents = messages.map(m => ({
      role: m.role === "ai" ? "model" : "user",
      parts: [{ text: m.text }]
    }));

    const apiBase = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
    const geminiRes = await fetch(`${apiBase}?key=${env.GEMINI_API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: geminiContents,
        generationConfig: { temperature: 0.3, maxOutputTokens: 900 }
      })
    });

    const data = await geminiRes.json();
    if (!geminiRes.ok) {
      return Response.json({ error: data.error?.message || "Gemini API error" }, { status: 500 });
    }

    const replyText =
      data.candidates?.[0]?.content?.parts?.[0]?.text ||
      "Sorry, I couldn't generate a response.";
    return Response.json({ text: replyText });
  } catch (err) {
    console.error("Chat request failed:", err);
    return Response.json({ error: "Server error processing request." }, { status: 500 });
  }
}
