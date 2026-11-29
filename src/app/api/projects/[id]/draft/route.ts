import { actorFrom, handle, json, laneOf, readJson } from "@/lib/http";
import { saveDraft } from "@/lib/store";
import { parseDraft, parseProjectId } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handle(
    request,
    async (identity) => {
      const file = await saveDraft(
        laneOf(identity),
        actorFrom(identity),
        parseProjectId(id),
        parseDraft(await readJson(request)),
      );
      return json(file);
    },
    { write: true },
  );
}
