import { actorFrom, handle, json, laneOf, readJson } from "@/lib/http";
import { addMessage } from "@/lib/store";
import { parseMessage, parseProjectId } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handle(
    request,
    async (identity) => {
      const file = await addMessage(
        laneOf(identity),
        actorFrom(identity),
        parseProjectId(id),
        parseMessage(await readJson(request)),
      );
      return json(file, 201);
    },
    { write: true },
  );
}
