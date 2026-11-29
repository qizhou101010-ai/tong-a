import "server-only";
import { headers } from "next/headers";
import { getIdentity, type Identity, type VerifiedIdentity } from "../../cursor/identity";
import { actorFrom } from "@/lib/http";
import type { Lane } from "@/lib/types";

export type PublicViewer = {
  label: string;
  kind: "person" | "key";
  simulated: boolean;
  stage: Lane;
};

export function presentViewer(identity: VerifiedIdentity): PublicViewer {
  const actor = actorFrom(identity);
  return {
    label: actor.label,
    kind: actor.kind,
    simulated: identity.simulated,
    stage: identity.stage === "preview" ? "preview" : "production",
  };
}

export async function currentIdentity(): Promise<Identity> {
  return getIdentity(await headers());
}
