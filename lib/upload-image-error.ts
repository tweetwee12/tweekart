// Maps an image-upload presign failure to a user-facing message.
//
// The presign routes (seller/admin/agent/catalog products) reply
// { ok: false, reason } for validation failures, but answer 403 with NO
// reason when the caller's role is wrong. So we key off the HTTP status too
// and never collapse an authorization failure into a generic "presign_failed"
// — that mislabelling is exactly what made the admin upload 403 unreadable.
export function imageUploadError(status: number, reason?: string): string {
  if (reason === "too_large") return "Image must be under 8 MB.";
  if (reason === "unsupported_type") return "Use a JPG, PNG, or WEBP image.";
  if (reason === "storage_unavailable") return "Image storage is unavailable right now. Please try again shortly.";
  if (reason === "suspended") return "Your account is suspended — uploads are disabled.";
  if (status === 403) return "You don't have permission to upload here. Please sign in again.";
  return "Couldn't start the upload.";
}
