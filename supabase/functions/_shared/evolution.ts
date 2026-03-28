/**
 * Evolution API v2 helper — send messages via Evolution API
 * Replaces Z-API integration
 */

export interface EvolutionCredentials {
  instanceName: string;
  evolutionUrl: string;
  evolutionApiKey: string;
}

/**
 * Send text message via Evolution API v2
 */
export async function evolutionSendText(
  creds: EvolutionCredentials,
  phone: string,
  message: string,
  messageId?: string,
): Promise<void> {
  if (!creds.instanceName || !creds.evolutionUrl || !creds.evolutionApiKey) {
    throw new Error("evolution_missing_credentials");
  }

  // Sanitize message — limit to 4096 chars
  const sanitizedMessage = message.slice(0, 4096);

  // Normalize phone: ensure it has @s.whatsapp.net suffix
  const number = phone.replace("@s.whatsapp.net", "").replace("@c.us", "");

  const url = `${creds.evolutionUrl.replace(/\/$/, "")}/message/sendText/${encodeURIComponent(creds.instanceName)}`;

  const body: Record<string, any> = {
    number,
    text: sanitizedMessage,
    delay: 1000,
  };

  if (messageId) {
    body.quoted = { key: { id: messageId } };
  }

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: creds.evolutionApiKey,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    console.error(`evolution_send_error:${resp.status}:${txt.slice(0, 200)}`);
    throw new Error(`evolution_send_error:${resp.status}`);
  }
}

/**
 * Sanitize/validate WhatsApp number via Evolution API
 */
export async function evolutionSanitizeNumber(
  creds: EvolutionCredentials,
  rawNumber: string,
): Promise<string | null> {
  if (!rawNumber) return null;

  // If already a valid JID, return as-is
  if (rawNumber.includes("@s.whatsapp.net") && !rawNumber.startsWith("30")) {
    return rawNumber;
  }

  const cleanNumber = rawNumber.split("@")[0].split(":")[0];

  try {
    const url = `${creds.evolutionUrl.replace(/\/$/, "")}/chat/whatsappNumbers/${encodeURIComponent(creds.instanceName)}`;

    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: creds.evolutionApiKey,
      },
      body: JSON.stringify({ numbers: [cleanNumber] }),
    });

    const data = await resp.json().catch(() => null);
    if (data && Array.isArray(data) && data[0]?.exists) {
      return data[0]?.jid || `${cleanNumber}@s.whatsapp.net`;
    }
  } catch (e) {
    console.error("evolution_sanitize_error:", e);
  }

  // Fallback: assume valid
  return `${cleanNumber}@s.whatsapp.net`;
}

/**
 * Load Evolution API credentials for a customer_product from evolution_instances
 */
export async function loadEvolutionCredentials(
  service: any,
  customerProductId: string,
): Promise<EvolutionCredentials | null> {
  const { data: instance } = await service
    .from("evolution_instances")
    .select("instance_name, evolution_url, evolution_apikey")
    .eq("customer_product_id", customerProductId)
    .eq("is_active", true)
    .maybeSingle();

  if (!instance?.instance_name || !instance?.evolution_url || !instance?.evolution_apikey) {
    return null;
  }

  return {
    instanceName: instance.instance_name,
    evolutionUrl: instance.evolution_url,
    evolutionApiKey: instance.evolution_apikey,
  };
}
