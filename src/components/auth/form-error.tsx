export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-error/30 bg-error-soft px-4 py-3 text-sm font-medium text-error"
    >
      {message}
    </div>
  );
}
