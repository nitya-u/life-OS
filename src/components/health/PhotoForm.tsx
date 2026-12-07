"use client";
import { useRef, useState, useTransition } from "react";

/** Shrinks a photo to at most `max` px on the long side as JPEG, so uploads stay small and fast. */
async function shrink(file: File, max = 1600): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob((b) => res(b ?? file), "image/jpeg", 0.82));
  } catch {
    return file;
  }
}

type Result = { ok: boolean; message: string };

/**
 * A form with an optional photo. The photo is resized in the browser, then the form goes to a
 * server action that returns a short message (e.g. Martha's calorie estimate).
 */
export function PhotoForm({
  action,
  children,
  photoLabel = "Photo",
  requirePhoto = false,
  className = "",
  submitLabel = "Log",
  pendingLabel = "Working…",
}: {
  action: (f: FormData) => Promise<Result>;
  children?: React.ReactNode;
  photoLabel?: string;
  requirePhoto?: boolean;
  className?: string;
  submitLabel?: string;
  pendingLabel?: string;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [msg, setMsg] = useState<Result | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    start(async () => {
      const file = data.get("photo");
      if (file instanceof File && file.size > 0) data.set("photo", new File([await shrink(file)], "photo.jpg", { type: "image/jpeg" }));
      else if (requirePhoto) return setMsg({ ok: false, message: "Choose a photo first." });
      const r = await action(data);
      setMsg(r);
      if (r.ok) {
        form.reset();
        setPreview(null);
      }
    });
  };

  return (
    <form ref={ref} onSubmit={submit} className={className}>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <label className="btn-quiet cursor-pointer" title={photoLabel}>
          <input
            type="file"
            name="photo"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              setPreview(f ? URL.createObjectURL(f) : null);
            }}
          />
          {preview ? "Photo ✓" : photoLabel}
        </label>
        <button type="submit" className="btn" disabled={pending} aria-busy={pending}>
          {pending ? pendingLabel : submitLabel}
        </button>
      </div>
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="" className="mt-2 h-20 w-20 rounded-lg object-cover" />
      )}
      {msg && <p className={`mt-2 text-xs ${msg.ok ? "text-muted" : "text-bad"}`}>{msg.message}</p>}
    </form>
  );
}
