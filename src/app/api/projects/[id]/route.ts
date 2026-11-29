import { handle, json, laneOf, readJson } from "@/lib/http";
import { deleteProject, getCase, updateProject } from "@/lib/store";
import { parseProjectId, parseUpdateProject } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handle(request, async (identity) => {
    const file = await getCase(laneOf(identity), parseProjectId(id));
    if (!file) return json({ error: "没有这份项目" }, 404);
    return json(file);
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handle(
    request,
    async (identity) => {
      const file = await updateProject(
        laneOf(identity),
        parseProjectId(id),
        parseUpdateProject(await readJson(request)),
      );
      return json(file);
    },
    { write: true },
  );
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handle(
    request,
    async (identity) => {
      await deleteProject(laneOf(identity), parseProjectId(id));
      return json({ ok: true });
    },
    { write: true },
  );
}
