import { NextResponse } from "next/server";
import { resolveCoverForDelivery } from "@/server/services/course-cover-service";
import { readCoverFile } from "@/server/media/cover-storage";
import { OUTPUT_CONTENT_TYPE } from "@/server/media/image-processing";
import { getCurrentUser } from "@/server/auth/current-user";
import { handleRouteError } from "@/lib/api/handle-route";
import { ServiceError } from "@/lib/api/service-error";

export const runtime = "nodejs"; // filesystem reads require the Node runtime, never Edge.

type RouteParams = { params: Promise<{ slug: string; key: string }> };

/**
 * Serves a course's processed cover image. Not rendered through Next's
 * built-in image optimiser - that would route the request through a
 * shared, URL-keyed cache layer that has no concept of this route's
 * per-request authorisation decision, risking a cached published
 * response being served after a course is unpublished, or (worse) an
 * authorised draft preview being cached and then served to a visitor
 * who should never see it. A plain route handler re-runs the real
 * authorisation check on every request instead. See docs/API.md
 * "GET /api/courses/[slug]/cover/[key]".
 */
export async function GET(request: Request, { params }: RouteParams) {
  try {
    const { slug, key } = await params;
    const user = await getCurrentUser();
    const { key: resolvedKey } = await resolveCoverForDelivery(user, slug, key);

    const buffer = await readCoverFile(resolvedKey);
    if (!buffer) {
      // The database reference exists but the file itself is missing
      // (e.g. manual disk interference, or a documented orphan-cleanup
      // edge case) - fail the same safe, concealing way as any other
      // inaccessible image, not with a 500.
      throw ServiceError.notFound("Image not found.");
    }

    // The storage key is itself a version - a replacement always gets a
    // brand-new key, so a given key's BYTES never change. But a course's
    // PUBLIC ACCESSIBILITY can change for the same key (unpublish) without
    // a new key being minted, and a shared/browser cache honouring a long
    // max-age would keep serving those bytes without ever re-contacting
    // this route's authorisation check. Immutable bytes are not the same
    // guarantee as immutable access - every response is private/no-store,
    // for both published and draft covers, so a publication change always
    // takes effect on the next request. This cannot retroactively revoke
    // bytes a client already downloaded and cached before the change.
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": OUTPUT_CONTENT_TYPE,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
