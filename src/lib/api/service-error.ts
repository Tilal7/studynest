/**
 * Thrown by services (never by repositories) to signal a client-safe
 * failure. Route handlers catch exactly this type (plus ZodError) and
 * map it to the documented `{success:false,error}` response shape - see
 * `handleRouteError` in `./handle-route.ts`. Anything else that escapes a
 * service is treated as unexpected and returned as a generic 500, never
 * forwarded verbatim to the client (docs/API.md "Error-response contract").
 */
export class ServiceError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    code: string,
    status: number,
    message: string,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    this.status = status;
    this.fieldErrors = fieldErrors;
  }

  static unauthenticated(message = "You must be signed in to do that."): ServiceError {
    return new ServiceError("UNAUTHENTICATED", 401, message);
  }

  static forbidden(message = "You do not have permission to do that."): ServiceError {
    return new ServiceError("FORBIDDEN", 403, message);
  }

  static courseNotFound(message = "Course not found."): ServiceError {
    return new ServiceError("COURSE_NOT_FOUND", 404, message);
  }

  static lessonNotFound(message = "Lesson not found."): ServiceError {
    return new ServiceError("LESSON_NOT_FOUND", 404, message);
  }

  static validation(
    fieldErrors: Record<string, string[]>,
    message = "Please correct the highlighted fields.",
  ): ServiceError {
    return new ServiceError("VALIDATION_ERROR", 400, message, fieldErrors);
  }

  static invalidRequest(message: string): ServiceError {
    return new ServiceError("INVALID_REQUEST", 400, message);
  }

  static conflict(message: string): ServiceError {
    return new ServiceError("CONFLICT", 409, message);
  }
}
