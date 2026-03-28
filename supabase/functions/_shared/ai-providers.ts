/**
 * Shared AI Provider helpers
 * Priority: groq → lovable (Lovable AI Gateway) → openai → google
 * 
 * Lovable AI Gateway uses LOVABLE_API_KEY (auto-provisioned) and provides
 * access to top-tier models (Gemini, GPT-5) without external API keys.
 */

// ========== Types ==========

export type ResolvedProvider = "groq" | "openai" | "google" | "lovable";

export interface AICallOptions {
  apiKey: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
}

export interface AIUsageResult {
  text: string;
  tokensInput: number;
  tokensOutput: number;
  tokensTotal: number;
}

// ========== Lovable AI Gateway (primary fallback) ==========

const LOVABLE_GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

export async function lovableChat(
  opts: AICallOptions,
  userContent: string | any[],
): Promise<AIUsageResult> {
  const resp = await fetch(LOVABLE_GATEWAY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model || "google/gemini-3-flash-preview",
      temperature: clampNumber(opts.temperature, 0, 2, 0.7),
      max_tokens: clampNumber(opts.maxTokens, 1, 8192, 512),
      messages: [
        { role: "system", content: opts.systemPrompt || "" },
        ...(typeof userContent === "string"
          ? [{ role: "user", content: userContent }]
          : [{ role: "user", content: userContent }]),
      ],
    }),
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    if (resp.status === 429) throw new Error("rate_limited:lovable_gateway");
    if (resp.status === 402) throw new Error("credits_exhausted:lovable_gateway");
    throw new Error(`lovable_error:${resp.status}:${safeStringify(json)}`);
  }
  const text = json?.choices?.[0]?.message?.content?.trim() || "";
  const usage = json?.usage;
  return {
    text,
    tokensInput: usage?.prompt_tokens || 0,
    tokensOutput: usage?.completion_tokens || 0,
    tokensTotal: usage?.total_tokens || 0,
  };
}

export async function lovableMultimodal(
  opts: AICallOptions,
  imageUrl: string,
  textPrompt: string,
): Promise<AIUsageResult> {
  const resp = await fetch(LOVABLE_GATEWAY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model || "google/gemini-2.5-flash",
      temperature: clampNumber(opts.temperature, 0, 2, 0.7),
      max_tokens: clampNumber(opts.maxTokens, 1, 8192, 512),
      messages: [
        { role: "system", content: opts.systemPrompt || "" },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: imageUrl } },
            { type: "text", text: textPrompt },
          ],
        },
      ],
    }),
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(`lovable_multimodal_error:${resp.status}:${safeStringify(json)}`);
  const text = json?.choices?.[0]?.message?.content?.trim() || "";
  const usage = json?.usage;
  return {
    text,
    tokensInput: usage?.prompt_tokens || 0,
    tokensOutput: usage?.completion_tokens || 0,
    tokensTotal: usage?.total_tokens || 0,
  };
}

// ========== Groq (OpenAI-compatible) ==========

export async function groqChat(
  opts: AICallOptions,
  userContent: string | any[],
): Promise<AIUsageResult> {
  const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model || "llama-3.3-70b-versatile",
      temperature: clampNumber(opts.temperature, 0, 2, 0.7),
      max_tokens: clampNumber(opts.maxTokens, 1, 8192, 512),
      messages: [
        { role: "system", content: opts.systemPrompt || "" },
        ...(typeof userContent === "string"
          ? [{ role: "user", content: userContent }]
          : [{ role: "user", content: userContent }]),
      ],
    }),
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(`groq_error:${resp.status}:${safeStringify(json)}`);
  const text = json?.choices?.[0]?.message?.content?.trim() || "";
  const usage = json?.usage;
  return {
    text,
    tokensInput: usage?.prompt_tokens || 0,
    tokensOutput: usage?.completion_tokens || 0,
    tokensTotal: usage?.total_tokens || 0,
  };
}

// ========== OpenAI (fallback) ==========

export async function openaiChat(
  opts: AICallOptions,
  userContent: string | any[],
): Promise<AIUsageResult> {
  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model || "gpt-4o-mini",
      temperature: clampNumber(opts.temperature, 0, 2, 0.7),
      max_tokens: clampNumber(opts.maxTokens, 1, 4096, 512),
      messages: [
        { role: "system", content: opts.systemPrompt || "" },
        { role: "user", content: userContent },
      ],
    }),
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(`openai_error:${resp.status}:${safeStringify(json)}`);
  const text = json?.choices?.[0]?.message?.content?.trim() || "";
  const usage = json?.usage;
  return {
    text,
    tokensInput: usage?.prompt_tokens || 0,
    tokensOutput: usage?.completion_tokens || 0,
    tokensTotal: usage?.total_tokens || 0,
  };
}

export async function openaiTranscribe(apiKey: string, audioBlob: Blob): Promise<string> {
  const formData = new FormData();
  formData.append("file", audioBlob, "audio.ogg");
  formData.append("model", "whisper-1");
  formData.append("language", "pt");

  const resp = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: formData,
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(`whisper_error:${resp.status}:${safeStringify(json)}`);
  return json?.text || "";
}

// ========== Google Gemini (fallback) ==========

function geminiModelPath(model?: string): string {
  const m = model || "gemini-2.5-flash";
  return m.startsWith("models/") ? m : `models/${m}`;
}

export async function geminiChat(
  opts: AICallOptions,
  userText: string,
): Promise<AIUsageResult> {
  const url = `https://generativelanguage.googleapis.com/v1beta/${geminiModelPath(opts.model)}:generateContent?key=${encodeURIComponent(opts.apiKey)}`;

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      generationConfig: {
        temperature: clampNumber(opts.temperature, 0, 2, 0.7),
        maxOutputTokens: clampNumber(opts.maxTokens, 1, 8192, 512),
      },
      systemInstruction: { parts: [{ text: opts.systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userText }] }],
    }),
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(`gemini_error:${resp.status}:${safeStringify(json)}`);
  const text = extractGeminiText(json);
  const usage = json?.usageMetadata;
  return {
    text,
    tokensInput: usage?.promptTokenCount || 0,
    tokensOutput: usage?.candidatesTokenCount || 0,
    tokensTotal: usage?.totalTokenCount || 0,
  };
}

export async function geminiMultimodal(
  opts: AICallOptions,
  inlineData: { mimeType: string; data: string },
  textPrompt: string,
): Promise<AIUsageResult> {
  const url = `https://generativelanguage.googleapis.com/v1beta/${geminiModelPath(opts.model)}:generateContent?key=${encodeURIComponent(opts.apiKey)}`;

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      generationConfig: {
        temperature: clampNumber(opts.temperature, 0, 2, 0.7),
        maxOutputTokens: clampNumber(opts.maxTokens, 1, 8192, 512),
      },
      systemInstruction: { parts: [{ text: opts.systemPrompt }] },
      contents: [{
        role: "user",
        parts: [
          { inlineData },
          { text: textPrompt },
        ],
      }],
    }),
  });

  const json = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(`gemini_multimodal_error:${resp.status}:${safeStringify(json)}`);
  const text = extractGeminiText(json);
  const usage = json?.usageMetadata;
  return {
    text,
    tokensInput: usage?.promptTokenCount || 0,
    tokensOutput: usage?.candidatesTokenCount || 0,
    tokensTotal: usage?.totalTokenCount || 0,
  };
}

// ========== Unified dispatchers ==========

export async function processText(
  provider: ResolvedProvider,
  opts: AICallOptions,
  text: string,
): Promise<AIUsageResult> {
  if (provider === "lovable") return lovableChat(opts, text);
  if (provider === "groq") return groqChat(opts, text);
  if (provider === "google") return geminiChat(opts, text);
  return openaiChat(opts, text);
}

export async function processImage(
  provider: ResolvedProvider,
  opts: AICallOptions,
  imageUrl: string,
  caption: string,
): Promise<AIUsageResult> {
  const prompt = caption || "Analise esta imagem detalhadamente. Responda em português.";

  // Lovable AI Gateway supports multimodal via image_url
  if (provider === "lovable") {
    return lovableMultimodal(opts, imageUrl, prompt);
  }

  if (provider === "google") {
    const { base64, mimeType } = await downloadAsBase64(imageUrl);
    return geminiMultimodal(opts, { mimeType, data: base64 }, prompt);
  }

  // Groq doesn't support vision natively — use Lovable AI Gateway for vision
  if (provider === "groq") {
    const lovableKey = Deno.env.get("LOVABLE_API_KEY");
    if (lovableKey) {
      const visionOpts = { ...opts, apiKey: lovableKey, model: "google/gemini-2.5-flash" };
      return lovableMultimodal(visionOpts, imageUrl, prompt);
    }
    return groqChat(opts, caption
      ? `O usuário enviou uma imagem com a legenda: "${caption}". Responda de forma útil em português.`
      : "O usuário enviou uma imagem. Infelizmente não consigo analisar imagens no momento. Peça para descrever o conteúdo em texto.");
  }

  return openaiChat(opts, [
    { type: "image_url", image_url: { url: imageUrl } },
    { type: "text", text: prompt },
  ]);
}

export async function processAudio(
  provider: ResolvedProvider,
  opts: AICallOptions,
  audioUrl: string,
): Promise<AIUsageResult> {
  // Lovable AI: download audio, convert to base64, send as multimodal
  if (provider === "lovable") {
    try {
      const { base64, mimeType } = await downloadAsBase64(audioUrl);
      const dataUrl = `data:${mimeType};base64,${base64}`;
      return lovableMultimodal(
        { ...opts, model: "google/gemini-2.5-flash" },
        dataUrl,
        "Transcreva este áudio com precisão e depois analise o conteúdo. Responda em português.",
      );
    } catch (e) {
      console.error("lovable_audio_error:", e);
      return lovableChat(opts, "O usuário enviou um áudio mas não foi possível processá-lo. Peça para enviar como texto.");
    }
  }

  if (provider === "google") {
    const { base64, mimeType } = await downloadAsBase64(audioUrl);
    return geminiMultimodal(
      opts,
      { mimeType, data: base64 },
      "Transcreva este áudio com precisão e depois analise o conteúdo. Responda em português.",
    );
  }

  // Groq: use Groq's whisper endpoint
  if (provider === "groq") {
    try {
      const audioResp = await fetch(audioUrl);
      if (!audioResp.ok) throw new Error(`audio_download_failed:${audioResp.status}`);
      const audioBlob = await audioResp.blob();

      const formData = new FormData();
      formData.append("file", audioBlob, "audio.ogg");
      formData.append("model", "whisper-large-v3");
      formData.append("language", "pt");

      const transcribeResp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${opts.apiKey}` },
        body: formData,
      });

      const transcribeJson = await transcribeResp.json().catch(() => null);
      if (!transcribeResp.ok) throw new Error(`groq_whisper_error:${transcribeResp.status}`);
      const transcription = transcribeJson?.text || "";
      return groqChat(opts, `[Transcrição do áudio]: ${transcription}`);
    } catch (e) {
      // Fallback to Lovable AI for audio if Groq fails
      const lovableKey = Deno.env.get("LOVABLE_API_KEY");
      if (lovableKey) {
        try {
          const { base64, mimeType } = await downloadAsBase64(audioUrl);
          const dataUrl = `data:${mimeType};base64,${base64}`;
          return lovableMultimodal(
            { ...opts, apiKey: lovableKey, model: "google/gemini-2.5-flash" },
            dataUrl,
            "Transcreva este áudio com precisão e depois analise o conteúdo. Responda em português.",
          );
        } catch { /* fall through */ }
      }
      return groqChat(opts, "O usuário enviou um áudio mas não foi possível transcrevê-lo. Peça para enviar como texto.");
    }
  }

  // OpenAI: Whisper + Chat
  const audioResp = await fetch(audioUrl);
  if (!audioResp.ok) throw new Error(`audio_download_failed:${audioResp.status}`);
  const audioBlob = await audioResp.blob();
  const transcription = await openaiTranscribe(opts.apiKey, audioBlob);
  return openaiChat(opts, `[Transcrição do áudio]: ${transcription}`);
}

export async function processDocument(
  provider: ResolvedProvider,
  opts: AICallOptions,
  documentUrl: string,
  fileName: string,
  mimeType?: string,
): Promise<AIUsageResult> {
  const prompt = `Analise este documento "${fileName}" detalhadamente. Resuma o conteúdo, extraia informações importantes e responda em português.`;

  if (provider === "lovable") {
    try {
      const resp = await fetch(documentUrl);
      if (!resp.ok) throw new Error(`doc_download_failed:${resp.status}`);
      const contentType = resp.headers.get("content-type") || "";
      if (contentType.includes("text") || contentType.includes("json") || contentType.includes("xml") || contentType.includes("csv")) {
        const text = await resp.text();
        return lovableChat(opts, `[Documento: ${fileName}]\n\n${text.slice(0, 12000)}\n\n---\n${prompt}`);
      }
      // Try as multimodal for PDFs/images
      const dataUrl = `data:${mimeType || contentType};base64,${btoa(String.fromCharCode(...new Uint8Array(await resp.arrayBuffer())))}`;
      return lovableMultimodal({ ...opts, model: "google/gemini-2.5-flash" }, dataUrl, prompt);
    } catch {
      return lovableChat(opts, `O usuário enviou um documento "${fileName}" mas não foi possível processá-lo.`);
    }
  }

  if (provider === "google") {
    const downloaded = await downloadAsBase64(documentUrl);
    return geminiMultimodal(
      opts,
      { mimeType: mimeType || downloaded.mimeType, data: downloaded.base64 },
      prompt,
    );
  }

  // Groq and OpenAI: download text content if possible
  try {
    const resp = await fetch(documentUrl);
    if (!resp.ok) throw new Error(`doc_download_failed:${resp.status}`);
    const contentType = resp.headers.get("content-type") || "";

    if (contentType.includes("text") || contentType.includes("json") || contentType.includes("xml") || contentType.includes("csv")) {
      const text = await resp.text();
      const truncated = text.slice(0, 8000);
      const chatFn = provider === "groq" ? groqChat : openaiChat;
      return chatFn(opts, `[Documento: ${fileName}]\n\n${truncated}\n\n---\nAnalise este documento detalhadamente. Responda em português.`);
    }

    // For binary docs with Groq, try Lovable AI fallback
    if (provider === "groq") {
      const lovableKey = Deno.env.get("LOVABLE_API_KEY");
      if (lovableKey) {
        const buffer = await resp.arrayBuffer();
        if (buffer.byteLength < 10 * 1024 * 1024) {
          const b64 = btoa(String.fromCharCode(...new Uint8Array(buffer)));
          const dataUrl = `data:${contentType};base64,${b64}`;
          return lovableMultimodal(
            { ...opts, apiKey: lovableKey, model: "google/gemini-2.5-flash" },
            dataUrl,
            prompt,
          );
        }
      }
    }

    const chatFn = provider === "groq" ? groqChat : openaiChat;
    return chatFn(opts, `O usuário enviou um documento chamado "${fileName}" (tipo: ${contentType}). Peça ao usuário para copiar e colar o conteúdo como texto.`);
  } catch {
    const chatFn = provider === "groq" ? groqChat : openaiChat;
    return chatFn(opts, `O usuário enviou um documento "${fileName}" mas não foi possível acessá-lo.`);
  }
}

export async function processVideo(
  provider: ResolvedProvider,
  opts: AICallOptions,
  videoUrl: string,
  caption?: string,
): Promise<AIUsageResult> {
  const prompt = caption
    ? `O usuário enviou um vídeo com a legenda: "${caption}". Analise e responda em português.`
    : "O usuário enviou um vídeo. Analise o conteúdo e responda em português.";

  if (provider === "lovable") {
    try {
      return lovableMultimodal({ ...opts, model: "google/gemini-2.5-flash" }, videoUrl, prompt);
    } catch {
      return lovableChat(opts, `${prompt}\n\n(Nota: não foi possível processar o vídeo.)`);
    }
  }

  if (provider === "google") {
    try {
      const { base64, mimeType } = await downloadAsBase64(videoUrl);
      return geminiMultimodal(opts, { mimeType, data: base64 }, prompt);
    } catch {
      return geminiChat(opts, `${prompt}\n\n(Nota: não foi possível baixar o vídeo para análise visual.)`);
    }
  }

  // Groq: try Lovable AI for video analysis
  if (provider === "groq") {
    const lovableKey = Deno.env.get("LOVABLE_API_KEY");
    if (lovableKey) {
      try {
        return lovableMultimodal(
          { ...opts, apiKey: lovableKey, model: "google/gemini-2.5-flash" },
          videoUrl,
          prompt,
        );
      } catch { /* fall through */ }
    }
  }

  const chatFn = provider === "groq" ? groqChat : openaiChat;
  return chatFn(opts, prompt + "\n\n(Nota: análise visual de vídeo não disponível neste modelo.)");
}

export async function processSticker(
  provider: ResolvedProvider,
  opts: AICallOptions,
  stickerUrl: string,
): Promise<AIUsageResult> {
  const prompt = "O usuário enviou um sticker/figurinha. Reaja de forma divertida e amigável em português.";

  if (provider === "lovable") {
    return lovableMultimodal(opts, stickerUrl, prompt);
  }

  if (provider === "google") {
    const { base64, mimeType } = await downloadAsBase64(stickerUrl);
    return geminiMultimodal(opts, { mimeType, data: base64 }, prompt);
  }

  if (provider === "groq") {
    const lovableKey = Deno.env.get("LOVABLE_API_KEY");
    if (lovableKey) {
      return lovableMultimodal({ ...opts, apiKey: lovableKey, model: "google/gemini-2.5-flash" }, stickerUrl, prompt);
    }
    return groqChat(opts, prompt);
  }

  return openaiChat(opts, [
    { type: "image_url", image_url: { url: stickerUrl } },
    { type: "text", text: prompt },
  ]);
}

// ========== Credential resolution ==========

export interface ResolvedCredentials {
  apiKey: string;
  resolvedProvider: ResolvedProvider;
  model: string;
}

/**
 * Resolves AI credentials based on provider setting.
 * Priority: groq (user key) → lovable (auto) → openai → google
 * 
 * LOVABLE_API_KEY is always available as ultimate fallback.
 */
export async function resolveAICredentials(
  service: any,
  provider: string,
  userId: string,
  configModel?: string | null,
  customerProductId?: string | null,
): Promise<ResolvedCredentials | null> {
  let apiKey = "";
  let resolvedProvider: ResolvedProvider = "groq";

  if (provider === "groq" || provider === "novalink" || provider === "lovable") {
    // First try Groq keys
    if (provider !== "lovable") {
      // Try evolution_instances groq_api_key for this customer_product
      if (customerProductId) {
        const { data: evoInstance } = await service
          .from("evolution_instances")
          .select("groq_api_key")
          .eq("customer_product_id", customerProductId)
          .eq("is_active", true)
          .maybeSingle();

        if (evoInstance?.groq_api_key?.trim()) {
          apiKey = evoInstance.groq_api_key.trim();
          resolvedProvider = "groq";
        }
      }

      // Fallback: client's groq key in product_credentials
      if (!apiKey) {
        for (const slug of ["bots-automacao", "ai"]) {
          const { data: cred } = await service
            .from("product_credentials")
            .select("credential_value")
            .eq("user_id", userId)
            .eq("product_slug", slug)
            .eq("credential_key", "groq_api_key")
            .maybeSingle();

          if (cred?.credential_value?.trim()) {
            apiKey = cred.credential_value.trim();
            resolvedProvider = "groq";
            break;
          }
        }
      }
    }

    // Fallback: Lovable AI Gateway (always available)
    if (!apiKey) {
      const lovableKey = Deno.env.get("LOVABLE_API_KEY");
      if (lovableKey) {
        apiKey = lovableKey;
        resolvedProvider = "lovable";
      }
    }

    // Fallback for novalink: try admin's keys
    if (!apiKey && provider === "novalink") {
      const { data: adminRole } = await service
        .from("user_roles")
        .select("user_id")
        .eq("role", "admin")
        .limit(1)
        .maybeSingle();

      if (adminRole?.user_id) {
        for (const [key, prov] of [["groq_api_key", "groq"], ["openai_api_key", "openai"], ["google_api_key", "google"]] as const) {
          const { data: cred } = await service
            .from("product_credentials")
            .select("credential_value")
            .eq("user_id", adminRole.user_id)
            .eq("product_slug", "ai")
            .eq("credential_key", key)
            .maybeSingle();

          if (cred?.credential_value?.trim()) {
            apiKey = cred.credential_value.trim();
            resolvedProvider = prov;
            break;
          }
        }
      }
    }
  } else {
    // Explicit provider: openai or google
    resolvedProvider = provider === "google" ? "google" : "openai";
    const credKey = resolvedProvider === "google" ? "google_api_key" : "openai_api_key";

    for (const slug of ["bots-automacao", "ai"]) {
      const { data: cred } = await service
        .from("product_credentials")
        .select("credential_value")
        .eq("user_id", userId)
        .eq("product_slug", slug)
        .eq("credential_key", credKey)
        .maybeSingle();

      if (cred?.credential_value?.trim()) {
        apiKey = cred.credential_value.trim();
        break;
      }
    }

    // Even for explicit providers, fallback to Lovable AI
    if (!apiKey) {
      const lovableKey = Deno.env.get("LOVABLE_API_KEY");
      if (lovableKey) {
        apiKey = lovableKey;
        resolvedProvider = "lovable";
      }
    }
  }

  if (!apiKey) return null;

  // Default model per provider
  const defaultModels: Record<ResolvedProvider, string> = {
    lovable: "google/gemini-3-flash-preview",
    groq: "llama-3.3-70b-versatile",
    google: "gemini-2.5-flash",
    openai: "gpt-4o-mini",
  };

  let model = configModel || defaultModels[resolvedProvider];

  // Validate model matches provider
  if (resolvedProvider === "lovable") {
    // Lovable AI supports multiple model formats - map common ones
    const isGroqModel = model.startsWith("llama") || model.startsWith("mixtral") || model.startsWith("gemma");
    const isGeminiModel = model.startsWith("gemini");
    const isOpenAIModel = model.startsWith("gpt") || model.startsWith("o1") || model.startsWith("o3");
    
    if (isGroqModel) {
      model = "google/gemini-3-flash-preview"; // Map Groq models to Lovable equivalent
    } else if (isGeminiModel && !model.startsWith("google/")) {
      model = `google/${model}`; // Add prefix for Lovable gateway
    } else if (isOpenAIModel && !model.startsWith("openai/")) {
      model = `openai/${model}`;
    } else if (!model.includes("/")) {
      model = defaultModels.lovable;
    }
  } else {
    const isGroqModel = model.startsWith("llama") || model.startsWith("mixtral") || model.startsWith("gemma");
    const isGeminiModel = model.startsWith("models/") || model.startsWith("gemini");
    const isOpenAIModel = model.startsWith("gpt") || model.startsWith("o1") || model.startsWith("o3");

    if (resolvedProvider === "groq" && !isGroqModel) {
      model = defaultModels.groq;
    } else if (resolvedProvider === "google" && !isGeminiModel) {
      model = defaultModels.google;
    } else if (resolvedProvider === "openai" && !isOpenAIModel) {
      model = defaultModels.openai;
    }
  }

  return { apiKey, resolvedProvider, model };
}

// ========== Helpers ==========

async function downloadAsBase64(url: string): Promise<{ base64: string; mimeType: string }> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`download_failed:${resp.status}`);

  const buffer = await resp.arrayBuffer();
  if (buffer.byteLength > 10 * 1024 * 1024) {
    throw new Error("file_too_large:max_10mb");
  }

  const base64 = btoa(String.fromCharCode(...new Uint8Array(buffer)));
  const mimeType = resp.headers.get("content-type") || "application/octet-stream";
  return { base64, mimeType };
}

function extractGeminiText(json: any): string {
  return json?.candidates?.[0]?.content?.parts
    ?.map((p: any) => p?.text)
    .filter(Boolean)
    .join("\n")
    ?.trim() || "";
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safeStringify(obj: unknown): string {
  try {
    const s = JSON.stringify(obj);
    return s.length > 500 ? s.slice(0, 500) + "…" : s;
  } catch {
    return "[unserializable]";
  }
}
