/**
 * Optional Gemini API function-calling adapter.
 * Activates automatically when GEMINI_API_KEY is set in the environment.
 * Falls back cleanly to the offline interpreter if unavailable or unconfigured.
 */
export async function interpretPromptWithGemini({ prompt, state, tools, apiKey, model }) {
  if (!apiKey) return null;

  const targetModel = model || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemInstruction = [
    'You are Helium Studio AI Composer inside a live Modular Monolith DAW inspired by Google Gemini Helium.',
    'Respond ONLY with appropriate function calls to mutate the live looping music session, plus a brief 1-sentence Polish/English reply matching the user language.',
    'If the user is just reacting (e.g. "nice", "sick", "super"), call NO tools.',
    `Current session: bpm=${state.bpm}, key=${state.key}, style=${state.style}, songMode=${state.songMode}.`,
  ].join('\n');

  const body = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    tools: [
      {
        function_declarations: tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      },
    ],
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const calls = [];
  let textReply = '';

  for (const part of parts) {
    if (part.functionCall?.name) {
      calls.push({
        name: part.functionCall.name,
        args: part.functionCall.args || {},
      });
    } else if (part.text) {
      textReply += part.text;
    }
  }

  return {
    provider: `gemini:${targetModel}`,
    calls,
    reply: textReply.trim() || (calls.length ? `Wykonano ${calls.length} komend.` : 'OK.'),
  };
}
