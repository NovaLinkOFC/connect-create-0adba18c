// ========================================
// CORS CONFIGURATION - SECURITY HARDENED
// Whitelist + pattern matching for Lovable domains
// ========================================

const ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:3000",
  "https://agndhravgmcwpdjkozka.supabase.co",
];

function isAllowedOrigin(origin?: string | null): boolean {
  if (!origin) return false;

  if (ALLOWED_ORIGINS.includes(origin)) return true;

  // Allow current and future Lovable preview/published domains
  // Examples:
  // - https://id-preview--<id>.lovable.app
  // - https://<id>.lovableproject.com
  if (origin.endsWith(".lovable.app")) return true;
  if (origin.endsWith(".lovableproject.com")) return true;

  return false;
}

export function getCorsHeaders(origin?: string | null): Record<string, string> {
  const allowed = isAllowedOrigin(origin) ? origin! : ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS, PUT, DELETE",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

export function handleCorsPreflightRequest(req: Request): Response {
  const origin = req.headers.get("Origin");
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders(origin),
  });
}

export function corsResponse(data: any, status: number, origin?: string | null): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...getCorsHeaders(origin),
      "Content-Type": "application/json",
    },
  });
}
