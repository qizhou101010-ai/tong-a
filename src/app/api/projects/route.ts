import { handle, json, laneOf, readJson } from "@/lib/http";
import { createProject, listProjects } from "@/lib/store";
import { parseCreateProject } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(request, async (identity) => {
    return json({ projects: await listProjects(laneOf(identity)) });
  });
}

export async function POST(request: Request) {
  return handle(
    request,
    async (identity) => {
      const file = await createProject(laneOf(identity), parseCreateProject(await readJson(request)));
      return json(file, 201);
    },
    { write: true },
  );
}
