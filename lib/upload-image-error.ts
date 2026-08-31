// Maps a product media (image/video) upload presign failure to a user-facing
// message. Callers pass which zone the upload came from (`kind`) so a
// too-large image and a too-large video get the right size mentioned.
//
// The presign routes (seller/admin/agent products) reply { ok: false, reason }
// for validation failures, but answer 403 with NO reason when the caller's
// role is wrong. So we key off the HTTP status too and never collapse an
// authorization failure into a generic "presign_failed" — that mislabelling
// is exactly what made the admin upload 403 unreadable.
export function imageUploadError(status: number, reason?: string, kind: "image" | "video" = "image"): string {
  if (reason === "too_large") return kind === "video" ? "Video must be under 5 MB." : "Image must be under 2 MB.";
  if (reason === "unsupported_type") {
    return kind === "video" ? "Use an MP4, WEBM, or MOV video." : "Use a JPG, PNG, or WEBP image.";
  }
  if (reason === "storage_unavailable") return "Storage is unavailable right now. Please try again shortly.";
  if (reason === "suspended") return "Your account is suspended — uploads are disabled.";
  if (status === 403) return "You don't have permission to upload here. Please sign in again.";
  return "Couldn't start the upload.";
}
