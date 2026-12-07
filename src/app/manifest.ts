import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Haven",
    short_name: "Haven",
    description: "Nitya's personal operating system",
    start_url: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#0f172a",
    shortcuts: [{ name: "Call me", short_name: "Call me", description: "Martha rings your phone", url: "/call-me" }],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
