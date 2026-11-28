export const MAX_IMAGE_BYTES = 800_000;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const images = new Set(["image/jpeg", "image/png", "image/webp"]);

export function guardVerificationPdf(file: File): File {
  if (file.size > MAX_PDF_BYTES || file.size === 0) throw new Error("Choose a readable, precompressed PDF no larger than 10 MiB.");
  return file; // Do not rasterize or downsample PDFs in the browser.
}

export async function compressImage(file: File): Promise<File> {
  if (!images.has(file.type) || !file.size) throw new Error("Choose a valid JPG, PNG, or WebP image.");
  if (file.size <= MAX_IMAGE_BYTES) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error("Couldn't read that image. Try another JPG, PNG, or WebP."); });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Image compression isn't available in this browser.");
    let scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    for (let pass = 0; pass < 6; pass++, scale *= 0.75) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.88, 0.74, 0.58]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size > 0 && blob.size <= MAX_IMAGE_BYTES) {
          return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, { type: blob.type });
        }
      }
    }
    throw new Error("Couldn't compress this image to 800,000 bytes. Choose a smaller image.");
  } finally { URL.revokeObjectURL(url); }
}
