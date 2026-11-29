import { handle, json, laneOf, readJson } from "@/lib/http";
import { updateTask } from "@/lib/store";
import { parseProjectId, parseTaskUpdate } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const { id, taskId } = await context.params;
  return handle(
    request,
    async (identity) => {
      const file = await updateTask(
        laneOf(identity),
        parseProjectId(id),
        parseProjectId(taskId),
        parseTaskUpdate(await readJson(request)),
      );
      return json(file);
    },
    { write: true },
  );
}
