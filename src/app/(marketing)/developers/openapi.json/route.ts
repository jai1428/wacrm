import { SITE_URL } from "@/content/marketing";
import { buildOpenApi } from "@/lib/developers/openapi";

// Public OpenAPI 3.1 description of the Metawox API (roadmap #42).
export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(buildOpenApi(SITE_URL), null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
