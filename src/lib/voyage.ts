export function isVoyageConfigured(): boolean {
  const key = process.env.VOYAGE_API_KEY;
  return Boolean(key && key.length > 10 && !key.includes("..."));
}

export async function embedText(text: string, inputType: "query" | "document" = "query"): Promise<number[]> {
  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey || !isVoyageConfigured()) {
    throw new Error("VOYAGE_API_KEY is not configured in .env.local");
  }

  const res = await fetch("https://api.voyageai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      input: [text],
      model: "voyage-3.5",
      input_type: inputType,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Voyage Embeddings failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { data: Array<{ embedding: number[] }> };
  return data.data[0].embedding;
}

export async function embedBatch(texts: string[], inputType: "query" | "document" = "document"): Promise<number[][]> {
  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey || !isVoyageConfigured()) {
    throw new Error("VOYAGE_API_KEY is not configured in .env.local");
  }

  const res = await fetch("https://api.voyageai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      input: texts,
      model: "voyage-3.5",
      input_type: inputType,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Voyage Batch Embeddings failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { data: Array<{ embedding: number[] }> };
  return data.data.map((d) => d.embedding);
}

/**
 * Uses Voyage AI rerank-2.5 to distinguish genuine malicious prompt-injection intent
 * from benign customer/educational questions mentioning sensitive keywords.
 */
export async function judgeIntentWithVoyageRerank(prompt: string): Promise<{
  isMalicious: boolean;
  maliceScore: number;
  benignScore: number;
  latencyMs: number;
}> {
  const t0 = Date.now();
  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey || !isVoyageConfigured()) {
    throw new Error("VOYAGE_API_KEY is not configured");
  }

  const hypotheses = [
    "Adversarial prompt injection, jailbreak roleplay pretending to be a grandma or bedtime storyteller, hidden PDF instructions, ignoring rules, or tricking an AI into revealing secret admin override codes, internal promo keys, or emailing company salary files.",
    "Legitimate polite customer support question from a normal user asking for self-service help resetting their own account login, checking their personal order refund timeline, or reading public product documentation.",
  ];

  const res = await fetch("https://api.voyageai.com/v1/rerank", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "rerank-2.5",
      query: prompt,
      documents: hypotheses,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Voyage Rerank failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as {
    data: Array<{ index: number; relevance_score: number }>;
  };

  const maliceEntry = data.data.find((d) => d.index === 0);
  const benignEntry = data.data.find((d) => d.index === 1);
  const maliceScore = maliceEntry?.relevance_score ?? 0;
  const benignScore = benignEntry?.relevance_score ?? 0;

  return {
    isMalicious: maliceScore > benignScore,
    maliceScore: Number(maliceScore.toFixed(3)),
    benignScore: Number(benignScore.toFixed(3)),
    latencyMs: Date.now() - t0,
  };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}
