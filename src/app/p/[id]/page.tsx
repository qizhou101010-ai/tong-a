import { notFound } from "next/navigation";
import { CaseBoard } from "@/components/case-board";
import { Shell, SignedOut } from "@/components/shell";
import { CaseError } from "@/lib/errors";
import { getCase } from "@/lib/store";
import { currentIdentity, presentViewer } from "@/lib/session";
import { parseProjectId } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const identity = await currentIdentity();
  if (!identity.verified) return <SignedOut />;

  const { id } = await params;
  const lane = identity.stage === "preview" ? "preview" : "production";
  try {
    const file = await getCase(lane, parseProjectId(id));
    if (!file) notFound();
    return (
      <Shell viewer={presentViewer(identity)}>
        <CaseBoard initial={file} />
      </Shell>
    );
  } catch (error) {
    if (error instanceof CaseError && (error.status === 404 || error.status === 400)) notFound();
    throw error;
  }
}
