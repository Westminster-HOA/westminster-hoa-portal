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
      fetch(`${origin}/search/search_index.json`).catch(() => null),
      fetch(`${origin}/repo_index.json`).catch(() => null)
    ]);

    const candidates = [];
    if (docsRes?.ok) {
      const docsData = await docsRes.json();
      for (const doc of docsData.docs || []) {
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
      for (const file of repoData.files || []) {
        candidates.push({
          source: "Shared Repository File",
          title: file.title,
          url: `${origin}${file.url}`,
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

    const apiBase = ["https:/", "googleapis.com", "v1beta", "models", "gemini-2.5-flash:generateContent"].join("/");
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
    return Response.json({ error: "Server error processing request." }, { status: 500 });
  }
}
