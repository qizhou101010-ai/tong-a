import { handle, json, laneOf, readJson } from "@/lib/http";
import { addTask } from "@/lib/store";
import { parseProjectId, parseTask } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handle(
    request,
    async (identity) => {
      const file = await addTask(laneOf(identity), parseProjectId(id), parseTask(await readJson(request)));
      return json(file, 201);
    },
    { write: true },
  );
}
