import { SITE_URL } from "@/content/marketing";
import { buildPostmanCollection } from "@/lib/developers/openapi";

// Public Postman v2.1 collection for the Metawox API (roadmap #42).
export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(buildPostmanCollection(SITE_URL), null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="metawox-postman-collection.json"',
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
