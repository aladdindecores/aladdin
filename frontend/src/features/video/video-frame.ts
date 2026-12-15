/**
 * A still from a video the seller just picked, made in the browser so its card has a picture at once. The real poster comes
 * from the transcoder (it runs on a schedule, minutes after the upload); until then the card shows this frame. The frame is a
 * small JPEG kept in sessionStorage by video id, so it survives a reload of the form but never leaves this browser.
 */
const KEY = "aladdin:video-frame:";

export function captureVideoFrame(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (value: string | null) => { URL.revokeObjectURL(url); video.removeAttribute("src"); video.load(); resolve(value); };
    const timer = window.setTimeout(() => done(null), 8000);
    video.muted = true;
    video.preload = "auto";
    video.playsInline = true;
    video.onerror = () => { window.clearTimeout(timer); done(null); };
    video.onloadedmetadata = () => { video.currentTime = Math.min(1, (video.duration || 2) / 2); };
    video.onseeked = () => {
      window.clearTimeout(timer);
      try {
        const width = 320;
        const height = Math.max(1, Math.round((video.videoHeight / (video.videoWidth || 1)) * width));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d")?.drawImage(video, 0, 0, width, height);
        done(canvas.toDataURL("image/jpeg", 0.7));
      } catch {
        done(null);
      }
    };
    video.src = url;
  });
}

export function rememberVideoFrame(videoId: string, frame: string): void {
  try { sessionStorage.setItem(KEY + videoId, frame); } catch { /* storage full or blocked: the card just shows its placeholder */ }
}

export function recalledVideoFrame(videoId: string): string | null {
  try { return sessionStorage.getItem(KEY + videoId); } catch { return null; }
}
