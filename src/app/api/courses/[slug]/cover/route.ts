import { NextRequest } from "next/server";
import {
  uploadCourseCover,
  removeCourseCover,
} from "@/server/services/course-cover-service";
import { MAX_UPLOAD_BYTES } from "@/server/media/image-processing";
import { getCurrentUser } from "@/server/auth/current-user";
import { apiSuccess } from "@/lib/api/response";
import { handleRouteError } from "@/lib/api/handle-route";
import { ServiceError } from "@/lib/api/service-error";
import { assertTrustedOrigin, parseBoundedFormData } from "@/lib/api/mutation-request";

export const runtime = "nodejs"; // image processing (sharp) and filesystem writes require the Node runtime, never Edge.

type RouteParams = { params: Promise<{ slug: string }> };

// Real image limit plus a small, fixed allowance for multipart overhead
// (boundary markers, field headers) - not an open-ended body size.
const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 65_536;

/** Uploads or replaces a course's cover image. See docs/API.md "POST /api/courses/[slug]/cover". */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug } = await params;
    const user = await getCurrentUser();

    const formData = await parseBoundedFormData(request, MAX_REQUEST_BYTES);
    const file = formData.get("cover");
    if (!file || typeof file === "string") {
      throw ServiceError.invalidRequest(
        "No image file was provided under the 'cover' field.",
      );
    }
    if (formData.getAll("cover").length > 1) {
      throw ServiceError.invalidRequest("Only one cover file may be uploaded at a time.");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { cover } = await uploadCourseCover(user, slug, buffer);
    return apiSuccess({ cover }, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Removes a course's cover, restoring the branded placeholder. See docs/API.md "DELETE /api/courses/[slug]/cover". */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    assertTrustedOrigin(request);
    const { slug } = await params;
    const user = await getCurrentUser();
    await removeCourseCover(user, slug);
    return apiSuccess({ removed: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
