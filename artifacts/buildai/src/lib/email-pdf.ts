export function pdfBytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export function openPdfPreview(bytes: Uint8Array) {
  const buffer = new Uint8Array(bytes.length);
  buffer.set(bytes);
  const url = URL.createObjectURL(new Blob([buffer.buffer], { type: "application/pdf" }));
  window.open(url, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
