import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";

import { corsResponse, handleCorsPreflightRequest } from "../_shared/cors.ts";
import { checkRateLimit, getClientIdentifier, RATE_LIMITS } from "../_shared/rate-limit.ts";
import { sanitizeString, validateUUID } from "../_shared/validation.ts";
import {
  processText,
  processImage,
  processAudio,
  processDocument,
  processVideo,
  processSticker,
  resolveAICredentials,
  type AIUsageResult,
} from "../_shared/ai-providers.ts";
import { evolutionSendText, loadEvolutionCredentials } from "../_shared/evolution.ts";

/**
 * WhatsApp Bot Engine — Multi-tenant with Evolution API + Groq (Llama 3)
 *
 * Flow:
 * 1. Receives webhook from Evolution API (instance name in payload)
 * 2. Looks up evolution_instances to find customer_product
 * 3. Loads AI config (Groq/Llama by default)
 * 4. Processes message and responds via Evolution API
 *
 * Supports two webhook modes:
 * A) Query params: ?token=...&customer_product_id=...  (legacy/direct)
 * B) Evolution API native: instance name in payload body
 */

// ========== Anti-flood ==========
const BLOCK_TTL_MS = 5 * 60 * 1000;
const blockMap = new Map<string, number>();

function isBlocked(phone: string): boolean {
  const exp = blockMap.get(phone);
  if (!exp) return false;
  if (Date.now() > exp) { blockMap.delete(phone); return false; }
  return true;
}
function setBlock(phone: string) { blockMap.set(phone, Date.now() + BLOCK_TTL_MS); }
function cleanupBlockMap() {
  const now = Date.now();
  for (const [k, v] of blockMap) { if (now > v) blockMap.delete(k); }
}

// ========== Per-phone rate limiter ==========
const phoneRateMap = new Map<string, number[]>();
const PHONE_RATE_WINDOW = 60_000;
const PHONE_RATE_MAX = 10;

function isPhoneRateLimited(phone: string): boolean {
  const now = Date.now();
  const timestamps = (phoneRateMap.get(phone) || []).filter(t => now - t < PHONE_RATE_WINDOW);
  if (timestamps.length >= PHONE_RATE_MAX) {
    phoneRateMap.set(phone, timestamps);
    return true;
  }
  timestamps.push(now);
  phoneRateMap.set(phone, timestamps);
  return false;
}

// ========== Conversation status (human vs AI) ==========
const conversationStatus = new Map<string, "ia" | "humano">();

function getConversationStatus(instanceName: string, phone: string): "ia" | "humano" {
  return conversationStatus.get(`${instanceName}::${phone}`) || "ia";
}

function setConversationStatus(instanceName: string, phone: string, status: "ia" | "humano") {
  conversationStatus.set(`${instanceName}::${phone}`, status);
  console.log(`🔄 [${instanceName}] Status de ${phone} mudou para: ${status.toUpperCase()}`);
}

// ========== Metrics logger ==========
async function logUsageMetrics(
  service: any,
  customerProductId: string,
  result: AIUsageResult,
  provider: string,
  model: string,
  processingMs: number,
  dataBytesIn: number,
  dataBytesOut: number,
) {
  try {
    await service.from("bot_usage_metrics").insert({
      customer_product_id: customerProductId,
      event_type: "ai_call",
      tokens_input: result.tokensInput,
      tokens_output: result.tokensOutput,
      tokens_total: result.tokensTotal,
      data_bytes_in: dataBytesIn,
      data_bytes_out: dataBytesOut,
      provider,
      model,
      processing_ms: processingMs,
    });
  } catch (e) {
    console.error("metrics_log_error:", e);
  }
}

// ========== Main ==========

serve(async (req) => {
  const origin = req.headers.get("Origin");

  if (req.method === "OPTIONS") return handleCorsPreflightRequest(req);
  if (req.method !== "POST") return corsResponse({ error: "method_not_allowed" }, 405, origin);

  const identifier = getClientIdentifier(req);
  const { limited } = checkRateLimit(identifier, RATE_LIMITS.WEBHOOK);
  if (limited) return corsResponse({ error: "rate_limited" }, 429, origin);

  try {
    const url = new URL(req.url);
    const queryToken = sanitizeString(url.searchParams.get("token") || "");
    const queryCustomerProductId = sanitizeString(url.searchParams.get("customer_product_id") || "");

    const bodyText = await req.text();
    if (bodyText.length > 500_000) return corsResponse({ error: "payload_too_large" }, 413, origin);

    let payload: any;
    try { payload = JSON.parse(bodyText); } catch { return corsResponse({ error: "invalid_json" }, 400, origin); }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const service = createClient(supabaseUrl, serviceKey);

    // ===== Resolve customer_product from webhook =====
    let customerProductId = "";
    let cpUserId = "";

    // Mode A: Query params (legacy)
    if (queryToken && queryCustomerProductId) {
      const uuidError = validateUUID(queryCustomerProductId, "customer_product_id");
      if (uuidError) return corsResponse({ error: "invalid_customer_product_id" }, 400, origin);

      const { data: cp } = await service
        .from("customer_products")
        .select("id, user_id")
        .eq("id", queryCustomerProductId)
        .eq("webhook_token", queryToken)
        .maybeSingle();

      if (!cp?.id) return corsResponse({ error: "unauthorized" }, 401, origin);
      customerProductId = cp.id;
      cpUserId = cp.user_id;
    }
    // Mode B: Evolution API native — instance name in payload
    else {
      const instanceName = payload?.instance || payload?.data?.instance;
      if (!instanceName) {
        return corsResponse({ error: "no_instance_or_token" }, 400, origin);
      }

      // Lookup instance
      const { data: evoInstance } = await service
        .from("evolution_instances")
        .select("customer_product_id, user_id")
        .eq("instance_name", instanceName)
        .eq("is_active", true)
        .maybeSingle();

      if (!evoInstance) {
        return corsResponse({ status: "instancia_nao_cadastrada" }, 404, origin);
      }

      customerProductId = evoInstance.customer_product_id;
      cpUserId = evoInstance.user_id;
    }

    // Check bot instance is active (soft check — don't block if table has no rows)
    const { data: botInstance } = await service
      .from("bot_instances")
      .select("is_active")
      .eq("customer_product_id", customerProductId)
      .maybeSingle();
    
    // Only skip if explicitly deactivated (is_active = false). If no row exists, proceed.
    if (botInstance && botInstance.is_active === false) {
      console.log(`Bot instance explicitly deactivated for ${customerProductId}`);
      return corsResponse({ ok: true, skipped: "bot_instance_inactive" }, 200, origin);
    }

    console.log(`✅ Processing message for customer_product: ${customerProductId}`);

    // Persist raw event
    service.from("whatsapp_inbox_events").insert({
      customer_product_id: customerProductId,
      source: "evolution",
      payload,
    }).then(({ error }: any) => { if (error) console.error("event_insert_error:", error.message); });

    // ===== Extract message fields (Evolution API v2 format) =====
    const instanceName = payload?.instance || "";
    const event = payload?.event;

    console.log(`📩 Webhook event: "${event}" from instance: "${instanceName}"`);

    // Only process message events
    if (event !== "messages.upsert") {
      console.log(`⏭️ Skipping non-message event: ${event}`);
      return corsResponse({ ok: true, skipped: "non_message_event", event }, 200, origin);
    }

    const data = payload?.data || {};
    const remoteJid = data?.key?.remoteJid || "";
    const fromMe = data?.key?.fromMe === true;
    const messageId = sanitizeString(data?.key?.id || "");

    // Extract phone from JID
    const phone = remoteJid.split("@")[0] || "";
    if (!phone) return corsResponse({ ok: true, skipped: "no_phone" }, 200, origin);

    // Extract text from various message types
    const msgObj = data?.message || {};
    const textContent = msgObj?.conversation
      || msgObj?.extendedTextMessage?.text
      || msgObj?.buttonsResponseMessage?.selectedDisplayText
      || "";

    // ===== Human vs AI logic =====
    if (fromMe) {
      if (textContent.trim().toLowerCase() === "/ativar_ia") {
        setConversationStatus(instanceName, phone, "ia");
        const evoCreds = await loadEvolutionCredentials(service, customerProductId);
        if (evoCreds) {
          await evolutionSendText(evoCreds, phone, "🤖 IA Reativada.");
        }
      } else if (getConversationStatus(instanceName, phone) === "ia" && !textContent.startsWith("/")) {
        setConversationStatus(instanceName, phone, "humano");
      }
      return corsResponse({ status: "acao_admin" }, 200, origin);
    }

    // If in human mode, skip AI
    if (getConversationStatus(instanceName, phone) === "humano") {
      return corsResponse({ ok: true, skipped: "ia_pausada" }, 200, origin);
    }

    // Block fromMe echo & rate limit
    cleanupBlockMap();
    if (isBlocked(phone)) return corsResponse({ ok: true, skipped: "blocked" }, 200, origin);
    if (isPhoneRateLimited(phone)) return corsResponse({ ok: true, skipped: "phone_rate_limited" }, 200, origin);

    // ===== Load client config =====
    const evoCreds = await loadEvolutionCredentials(service, customerProductId);
    if (!evoCreds) {
      console.error("Evolution creds missing for", customerProductId);
      return corsResponse({ ok: true, skipped: "no_evolution_creds" }, 200, origin);
    }

    // AI config
    const { data: aiConfig } = await service
      .from("ai_control_config")
      .select("provider, model, system_prompt, temperature, max_tokens, business_name, is_active")
      .eq("customer_product_id", customerProductId)
      .maybeSingle();

    const provider = (aiConfig?.provider as string) || "groq";
    const temperature = Number(aiConfig?.temperature ?? 0.7);
    const maxTokens = Number(aiConfig?.max_tokens ?? 512);
    let systemPrompt = (aiConfig?.system_prompt as string) ||
      `Você é o agente do negócio ${aiConfig?.business_name || ""}. Responda de forma objetiva e útil em português.`;

    // Load knowledge base
    try {
      const { data: knowledgeEntries } = await service
        .from("bot_knowledge_base")
        .select("title, content")
        .eq("customer_product_id", customerProductId)
        .eq("status", "ready")
        .order("created_at", { ascending: true });

      if (knowledgeEntries && knowledgeEntries.length > 0) {
        const knowledgeText = knowledgeEntries
          .map((e: any) => `### ${e.title}\n${(e.content || "").slice(0, 5000)}`)
          .join("\n\n");
        const truncatedKnowledge = knowledgeText.slice(0, 15000);
        systemPrompt += `\n\n=== BASE DE CONHECIMENTO ===\n${truncatedKnowledge}\n=== FIM ===`;
      }
    } catch (e) {
      console.error("knowledge_load_error:", e);
    }

    // Resolve AI credentials (Groq priority)
    const resolved = await resolveAICredentials(
      service,
      provider,
      cpUserId,
      aiConfig?.model,
      customerProductId,
    );

    if (!resolved) {
      console.error(`AI key missing: provider=${provider}, user=${cpUserId}`);
      await evolutionSendText(
        evoCreds,
        phone,
        "⚠️ O bot ainda não está configurado. O administrador precisa configurar a chave de IA no painel.",
        messageId,
      );
      return corsResponse({ ok: true, skipped: "no_ai_key" }, 200, origin);
    }

    const aiOpts = {
      apiKey: resolved.apiKey,
      model: resolved.model,
      systemPrompt,
      temperature,
      maxTokens,
    };

    // ===== Check FAQ before AI =====
    const hasImage = !!msgObj?.imageMessage;
    const hasAudio = !!msgObj?.audioMessage;
    const hasVideo = !!msgObj?.videoMessage;
    const hasDocument = !!msgObj?.documentMessage;
    const hasSticker = !!msgObj?.stickerMessage;
    const hasLocation = !!msgObj?.locationMessage;
    const hasContact = !!msgObj?.contactMessage;
    const hasText = !!textContent;

    const dataBytesIn = new TextEncoder().encode(bodyText).length;

    // FAQ matching
    if (hasText && textContent.trim()) {
      try {
        const { data: faqs } = await service
          .from("bot_faq")
          .select("id, question, answer, keywords")
          .eq("customer_product_id", customerProductId)
          .eq("is_active", true);

        if (faqs && faqs.length > 0) {
          const msgLower = textContent.toLowerCase().trim();
          const msgWords = msgLower.split(/\s+/);
          let bestMatch: typeof faqs[0] | null = null;
          let bestScore = 0;

          for (const faq of faqs) {
            let score = 0;
            const qLower = faq.question.toLowerCase();
            if (msgLower === qLower) score = 100;
            else if (qLower.includes(msgLower) || msgLower.includes(qLower)) score = 60;

            const keywords = (faq.keywords || []) as string[];
            if (keywords.length > 0) {
              const matched = keywords.filter((kw: string) => msgWords.some(w => w.includes(kw) || kw.includes(w)));
              score = Math.max(score, (matched.length / keywords.length) * 50);
            }

            const qWords = qLower.split(/\s+/).filter((w: string) => w.length > 2);
            if (qWords.length > 0) {
              const overlap = qWords.filter((w: string) => msgWords.some(mw => mw.includes(w) || w.includes(mw)));
              score = Math.max(score, (overlap.length / qWords.length) * 45);
            }

            if (score > bestScore) { bestScore = score; bestMatch = faq; }
          }

          if (bestMatch && bestScore >= 40) {
            await evolutionSendText(evoCreds, phone, bestMatch.answer, messageId);

            // Update FAQ hit count (fire & forget)
            service.from("bot_faq")
              .select("hit_count").eq("id", bestMatch.id).single()
              .then(({ data: faqRow }: any) => {
                if (faqRow) service.from("bot_faq").update({ hit_count: (faqRow.hit_count || 0) + 1 }).eq("id", bestMatch!.id).then(() => {});
              });

            // Log
            service.from("bot_conversation_logs").insert({ customer_product_id: customerProductId, source: "whatsapp", phone, direction: "inbound", message_text: textContent }).then(() => {});
            service.from("bot_conversation_logs").insert({ customer_product_id: customerProductId, source: "whatsapp", phone, direction: "outbound", message_text: `[FAQ] ${bestMatch.answer}`, tokens_used: 0, processing_ms: 0, provider: "faq", model: "faq" }).then(() => {});

            return corsResponse({ ok: true, type: "faq", matched: true, score: bestScore }, 200, origin);
          }
        }
      } catch (e) {
        console.error("faq_match_error:", e);
      }
    }

    // ===== Process with AI =====
    const startMs = Date.now();
    let result: AIUsageResult;
    let messageType = "text";

    if (hasImage) {
      messageType = "image";
      const imageUrl = msgObj.imageMessage?.url || "";
      const caption = sanitizeString(msgObj.imageMessage?.caption || "");
      result = imageUrl
        ? await processImage(resolved.resolvedProvider, aiOpts, imageUrl, caption)
        : { text: "Não consegui acessar a imagem.", tokensInput: 0, tokensOutput: 0, tokensTotal: 0 };
    } else if (hasVideo) {
      messageType = "video";
      const videoUrl = msgObj.videoMessage?.url || "";
      const caption = sanitizeString(msgObj.videoMessage?.caption || "");
      result = videoUrl
        ? await processVideo(resolved.resolvedProvider, aiOpts, videoUrl, caption)
        : { text: "Não consegui acessar o vídeo.", tokensInput: 0, tokensOutput: 0, tokensTotal: 0 };
    } else if (hasAudio) {
      messageType = "audio";
      const audioUrl = msgObj.audioMessage?.url || "";
      result = audioUrl
        ? await processAudio(resolved.resolvedProvider, aiOpts, audioUrl)
        : { text: "Não consegui acessar o áudio.", tokensInput: 0, tokensOutput: 0, tokensTotal: 0 };
    } else if (hasDocument) {
      messageType = "document";
      const docUrl = msgObj.documentMessage?.url || "";
      const fileName = sanitizeString(msgObj.documentMessage?.fileName || "documento");
      const mimeType = msgObj.documentMessage?.mimetype || undefined;
      result = docUrl
        ? await processDocument(resolved.resolvedProvider, aiOpts, docUrl, fileName, mimeType)
        : { text: "Não consegui acessar o documento.", tokensInput: 0, tokensOutput: 0, tokensTotal: 0 };
    } else if (hasSticker) {
      messageType = "sticker";
      const stickerUrl = msgObj.stickerMessage?.url || "";
      result = stickerUrl
        ? await processSticker(resolved.resolvedProvider, aiOpts, stickerUrl)
        : { text: "Recebi seu sticker! 😄", tokensInput: 0, tokensOutput: 0, tokensTotal: 0 };
    } else if (hasLocation) {
      messageType = "location";
      const lat = msgObj.locationMessage?.degreesLatitude || "";
      const lng = msgObj.locationMessage?.degreesLongitude || "";
      const locName = sanitizeString(msgObj.locationMessage?.name || "");
      result = await processText(resolved.resolvedProvider, aiOpts, `Localização: ${locName ? locName + " — " : ""}Lat: ${lat}, Lng: ${lng}`);
    } else if (hasContact) {
      messageType = "contact";
      const displayName = sanitizeString(msgObj.contactMessage?.displayName || "");
      const vcard = sanitizeString(msgObj.contactMessage?.vcard || "");
      result = await processText(resolved.resolvedProvider, aiOpts, `Contato recebido: ${displayName}. ${vcard ? `vCard: ${vcard.slice(0, 500)}` : ""}`);
    } else if (hasText) {
      messageType = "text";
      const userMessage = sanitizeString(textContent);
      result = userMessage
        ? await processText(resolved.resolvedProvider, aiOpts, userMessage)
        : { text: "", tokensInput: 0, tokensOutput: 0, tokensTotal: 0 };
    } else {
      messageType = "unknown";
      result = { text: "Recebi sua mensagem! Tente enviar como texto, imagem, áudio ou documento. 📎", tokensInput: 0, tokensOutput: 0, tokensTotal: 0 };
    }

    const processingMs = Date.now() - startMs;
    const dataBytesOut = new TextEncoder().encode(result.text).length;

    // Send reply
    if (result.text) {
      await evolutionSendText(evoCreds, phone, result.text, messageId);

      // Check if AI wants to pause
      try {
        const parsed = JSON.parse(result.text);
        if (parsed?.tipo === "pausar_ia") {
          setConversationStatus(instanceName, phone, "humano");
        }
      } catch { /* not JSON, that's fine */ }
    }

    // Log metrics + conversation (fire and forget)
    logUsageMetrics(service, customerProductId, result, resolved.resolvedProvider, resolved.model, processingMs, dataBytesIn, dataBytesOut);

    const typeLabels: Record<string, string> = {
      image: "🖼️ Imagem", video: "🎥 Vídeo", audio: "🎤 Áudio",
      document: "📄 Documento", sticker: "😀 Sticker", location: "📍 Localização",
      contact: "👤 Contato", unknown: "❓ Outro",
    };
    const inboundText = textContent || typeLabels[messageType] || "[Mensagem]";
    service.from("bot_conversation_logs").insert({
      customer_product_id: customerProductId, source: "whatsapp", phone, direction: "inbound", message_text: inboundText,
    }).then(({ error: e }: any) => { if (e) console.error("conv_log_in:", e.message); });

    if (result.text) {
      service.from("bot_conversation_logs").insert({
        customer_product_id: customerProductId, source: "whatsapp", phone, direction: "outbound",
        message_text: result.text, tokens_used: result.tokensTotal, processing_ms: processingMs,
        provider: resolved.resolvedProvider, model: resolved.model,
      }).then(({ error: e }: any) => { if (e) console.error("conv_log_out:", e.message); });
    }

    // Mark processed
    await service
      .from("whatsapp_inbox_events")
      .update({ processed_at: new Date().toISOString() })
      .eq("customer_product_id", customerProductId)
      .is("processed_at", null)
      .order("received_at", { ascending: false })
      .limit(1);

    return corsResponse({
      ok: true,
      type: messageType,
      provider,
      resolvedProvider: resolved.resolvedProvider,
    }, 200, origin);
  } catch (error) {
    console.error("whatsapp-bot-engine error:", error);
    return corsResponse({ error: "internal_error" }, 500, origin);
  }
});
