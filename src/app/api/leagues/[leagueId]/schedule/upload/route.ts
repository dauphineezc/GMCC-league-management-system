// src/app/api/leagues/[leagueId]/schedule/upload/route.ts
import { assertLeagueAdmin, isAuthFailure } from "@/lib/authGuards";
import { upsertSchedulePdf } from "@/lib/repositories/schedulePdfsRepo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PDF_BYTES = 4 * 1024 * 1024;
const PDF_MAGIC = Buffer.from("%PDF-");

function jsonError(error: string, status: number) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ leagueId: string }> }
) {
  const { leagueId: lid } = await params;
  const auth = await assertLeagueAdmin(lid);
  if (isAuthFailure(auth)) return auth.response;

  const form = await req.formData();
  const picked = form.get("pdf") || form.get("file");
  if (!picked || typeof picked === "string") {
    return new Response(
      JSON.stringify({ error: "Missing file (field 'pdf' or 'file')" }),
      {
        status: 400,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      }
    );
  }

  if (picked.size > MAX_PDF_BYTES) {
    return jsonError(`PDF must be ${MAX_PDF_BYTES / (1024 * 1024)} MB or smaller.`, 413);
  }

  const buf = Buffer.from(await picked.arrayBuffer());
  if (!buf.subarray(0, 5).equals(PDF_MAGIC)) {
    return jsonError("File must be a PDF.", 400);
  }

  const info = await upsertSchedulePdf(lid, {
    filename: picked.name,
    bytes: buf,
  });

  return new Response(
    JSON.stringify({
      ok: true,
      leagueId: lid,
      filename: info.filename,
      size: info.size,
      uploadedAt: info.uploadedAt,
    }),
    {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    }
  );
}
