import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("authorization") ?? "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Credentials from secrets — never exposed to client
    const EVOLUTION_URL = (Deno.env.get("EVOLUTION_API_URL") || "").replace(/\/$/, "");
    const EVOLUTION_APIKEY = Deno.env.get("EVOLUTION_GLOBAL_APIKEY") || "";

    if (!EVOLUTION_URL || !EVOLUTION_APIKEY) {
      console.error("Missing EVOLUTION_API_URL or EVOLUTION_GLOBAL_APIKEY secrets");
      return json({ error: "server_config_error" }, 500);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return json({ error: "unauthorized" }, 401);
    }

    const body = await req.json();
    const { action, customer_product_id } = body;

    if (!action) return json({ error: "missing_action" }, 400);
    if (!customer_product_id) return json({ error: "missing_customer_product_id" }, 400);

    const serviceClient = createClient(supabaseUrl, serviceRoleKey);

    // Verify user owns this customer_product or is admin
    const { data: cp } = await serviceClient
      .from("customer_products")
      .select("id, user_id")
      .eq("id", customer_product_id)
      .maybeSingle();

    if (!cp) return json({ error: "customer_product_not_found" }, 404);

    const { data: isAdmin } = await serviceClient.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    if (cp.user_id !== user.id && !isAdmin) {
      return json({ error: "forbidden" }, 403);
    }

    // Instance name = user email (sanitized)
    const instanceName = (user.email || user.id)
      .replace(/@/g, "_at_")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .substring(0, 100);

    // ─── ACTION: create_instance ─────────────────────────────────────
    if (action === "create_instance") {
      console.log("Creating instance:", instanceName, "URL:", `${EVOLUTION_URL}/instance/create`);

      // First try to check if instance already exists
      const fetchResp = await fetch(
        `${EVOLUTION_URL}/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`,
        { headers: { apikey: EVOLUTION_APIKEY } }
      ).catch(() => null);

      let existingInstance = null;
      if (fetchResp?.ok) {
        const fetchData = await fetchResp.json().catch(() => null);
        console.log("fetchInstances result:", JSON.stringify(fetchData));
        if (Array.isArray(fetchData) && fetchData.length > 0) {
          existingInstance = fetchData[0];
        } else if (fetchData?.instance) {
          existingInstance = fetchData;
        }
      } else if (fetchResp) {
        await fetchResp.text().catch(() => "");
      }

      let createData: any = null;

      if (existingInstance) {
        console.log("Instance already exists, skipping create");
        createData = existingInstance;
      } else {
        const createResp = await fetch(`${EVOLUTION_URL}/instance/create`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: EVOLUTION_APIKEY,
          },
          body: JSON.stringify({
            instanceName,
            integration: "WHATSAPP-BAILEYS",
            qrcode: true,
            rejectCall: false,
            groupsIgnore: true,
            alwaysOnline: false,
            readMessages: false,
            readStatus: false,
            syncFullHistory: false,
          }),
        });

        const respText = await createResp.text();
        console.log("create response status:", createResp.status, "body:", respText);

        try { createData = JSON.parse(respText); } catch { createData = null; }

        if (!createResp.ok) {
          // If 403/409 it might mean instance already exists — try to continue
          if (createResp.status === 403 || createResp.status === 409) {
            console.log("Create returned", createResp.status, "- instance may already exist, continuing...");
            createData = { instanceName };
          } else {
            const errMsg = createData?.message || createData?.error || `HTTP ${createResp.status}`;
            console.error("create_error:", errMsg);
            return json({ error: "create_failed", details: errMsg }, 400);
          }
        }
      }

      // Save to evolution_instances
      const { error: upsertErr } = await serviceClient
        .from("evolution_instances")
        .upsert(
          {
            customer_product_id,
            user_id: user.id,
            instance_name: instanceName,
            evolution_url: EVOLUTION_URL,
            evolution_apikey: EVOLUTION_APIKEY,
            is_active: true,
          },
          { onConflict: "customer_product_id" }
        );

      if (upsertErr) {
        console.error("upsert_error:", upsertErr);
      }

      return json({
        ok: true,
        instance_name: instanceName,
        qrcode: createData?.qrcode || null,
      });
    }

    // Helper: load instance from DB
    const loadInstance = async () => {
      const { data: inst } = await serviceClient
        .from("evolution_instances")
        .select("instance_name, id")
        .eq("customer_product_id", customer_product_id)
        .eq("is_active", true)
        .maybeSingle();
      return inst;
    };

    // ─── ACTION: connect (get QR code) ───────────────────────────────
    if (action === "connect") {
      let inst = await loadInstance();
      
      // If no local record, check if instance exists in Evolution API and sync
      if (!inst) {
        console.log("No local instance found, checking Evolution API for:", instanceName);
        const checkResp = await fetch(
          `${EVOLUTION_URL}/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`,
          { headers: { apikey: EVOLUTION_APIKEY } }
        ).catch(() => null);
        
        let exists = false;
        if (checkResp?.ok) {
          const checkData = await checkResp.json().catch(() => null);
          if ((Array.isArray(checkData) && checkData.length > 0) || checkData?.instance) {
            exists = true;
          }
        } else if (checkResp) {
          await checkResp.text().catch(() => "");
        }
        
        if (exists) {
          console.log("Instance exists in Evolution, syncing to DB");
          const { error: syncErr } = await serviceClient
            .from("evolution_instances")
            .upsert({
              customer_product_id,
              user_id: user.id,
              instance_name: instanceName,
              evolution_url: EVOLUTION_URL,
              evolution_apikey: EVOLUTION_APIKEY,
              is_active: true,
            }, { onConflict: "customer_product_id" });
          
          if (syncErr) console.error("sync upsert error:", syncErr);
          inst = { instance_name: instanceName, id: "" };
        } else {
          return json({ error: "no_instance_found" }, 404);
        }
      }

      const connectResp = await fetch(
        `${EVOLUTION_URL}/instance/connect/${encodeURIComponent(inst.instance_name)}`,
        { headers: { apikey: EVOLUTION_APIKEY } }
      );

      const connectData = await connectResp.json().catch(() => null);
      if (!connectResp.ok) {
        return json({
          error: "connect_failed",
          details: connectData?.message || `HTTP ${connectResp.status}`,
        }, 400);
      }

      return json({
        ok: true,
        qrcode: connectData?.base64 || connectData?.qrcode?.base64 || null,
        pairingCode: connectData?.pairingCode || null,
        status: connectData?.instance?.state || connectData?.state || "unknown",
      });
    }

    // ─── ACTION: status ──────────────────────────────────────────────
    if (action === "status") {
      const inst = await loadInstance();
      if (!inst) return json({ error: "no_instance_found" }, 404);

      const statusResp = await fetch(
        `${EVOLUTION_URL}/instance/connectionState/${encodeURIComponent(inst.instance_name)}`,
        { headers: { apikey: EVOLUTION_APIKEY } }
      );

      const statusData = await statusResp.json().catch(() => null);
      return json({
        ok: true,
        state: statusData?.instance?.state || statusData?.state || "unknown",
      });
    }

    // ─── ACTION: setup_webhook ───────────────────────────────────────
    if (action === "setup_webhook") {
      const inst = await loadInstance();
      if (!inst) return json({ error: "no_instance_found" }, 404);

      // Ensure unique webhook_token per customer_product
      const { data: cpData } = await serviceClient
        .from("customer_products")
        .select("id, webhook_token")
        .eq("id", customer_product_id)
        .single();

      let webhookToken = cpData?.webhook_token;
      if (!webhookToken) {
        const bytes = new Uint8Array(32);
        globalThis.crypto.getRandomValues(bytes);
        webhookToken = Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
        await serviceClient
          .from("customer_products")
          .update({ webhook_token: webhookToken })
          .eq("id", customer_product_id);
      }

      // Unique webhook URL per instance (token ensures security)
      const webhookUrl = `${supabaseUrl}/functions/v1/whatsapp-bot-engine?customer_product_id=${customer_product_id}&token=${webhookToken}`;
      console.log("Setting webhook for", inst.instance_name, "→", webhookUrl);

      const webhookPayload = {
        enabled: true,
        url: webhookUrl,
        webhookByEvents: false,
        webhookBase64: false,
        events: [
          "MESSAGES_UPSERT",
          "MESSAGES_UPDATE",
          "CONNECTION_UPDATE",
          "QRCODE_UPDATED",
        ],
      };

      // Try multiple Evolution API webhook endpoints and methods
      const encodedName = encodeURIComponent(inst.instance_name);
      const attempts = [
        { method: "POST", url: `${EVOLUTION_URL}/webhook/set/${encodedName}` },
        { method: "PUT",  url: `${EVOLUTION_URL}/webhook/set/${encodedName}` },
        { method: "POST", url: `${EVOLUTION_URL}/webhook/instance/${encodedName}` },
        { method: "PUT",  url: `${EVOLUTION_URL}/webhook/instance/${encodedName}` },
        // Some versions use /instance/webhook/
        { method: "POST", url: `${EVOLUTION_URL}/instance/webhook/${encodedName}` },
      ];

      let success = false;
      let lastError = "";

      for (const attempt of attempts) {
        try {
          console.log(`Trying webhook: ${attempt.method} ${attempt.url}`);
          const setResp = await fetch(attempt.url, {
            method: attempt.method,
            headers: {
              "Content-Type": "application/json",
              apikey: EVOLUTION_APIKEY,
            },
            body: JSON.stringify(webhookPayload),
          });

          const setText = await setResp.text();
          console.log("Webhook response:", setResp.status, setText.slice(0, 500));

          if (setResp.ok) {
            success = true;
            console.log("✅ Webhook configured via", attempt.method, attempt.url);
            break;
          }

          lastError = `${attempt.method} ${setResp.status}: ${setText.slice(0, 200)}`;
        } catch (e) {
          lastError = `${attempt.method}: ${String(e)}`;
          console.error("Webhook attempt failed:", attempt.url, e);
        }
      }

      if (!success) {
        return json({
          error: "webhook_setup_failed",
          details: lastError,
        }, 400);
      }

      return json({ ok: true, webhook_url: webhookUrl });
    }

    // ─── ACTION: delete_instance ─────────────────────────────────────
    if (action === "delete_instance") {
      const inst = await loadInstance();
      if (inst) {
        await fetch(
          `${EVOLUTION_URL}/instance/delete/${encodeURIComponent(inst.instance_name)}`,
          { method: "DELETE", headers: { apikey: EVOLUTION_APIKEY } }
        ).catch(() => {});

        await serviceClient
          .from("evolution_instances")
          .update({ is_active: false })
          .eq("id", inst.id);
      }
      return json({ ok: true });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (err) {
    console.error("instance-manager error:", err);
    return json({ error: "internal_error", message: String(err) }, 500);
  }
});
