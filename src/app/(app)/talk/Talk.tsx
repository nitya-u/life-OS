"use client";
import { useEffect, useRef, useState } from "react";

type State = "idle" | "connecting" | "live" | "ringing" | "error";

/** Live voice with Martha over WebRTC. The SDP goes through Haven, so the browser never holds an OpenAI key. */
export function Talk() {
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  function hangUp() {
    pc.current?.close();
    pc.current = null;
    mic.current?.getTracks().forEach((t) => t.stop());
    mic.current = null;
    setSpeaking(false);
    setState("idle");
  }

  useEffect(() => hangUp, []);

  async function start() {
    setError("");
    setState("connecting");
    try {
      const conn = new RTCPeerConnection();
      pc.current = conn;
      conn.ontrack = (e) => {
        if (audio.current) audio.current.srcObject = e.streams[0];
      };
      mic.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      mic.current.getTracks().forEach((t) => conn.addTrack(t, mic.current!));
      const events = conn.createDataChannel("oai-events");
      events.onmessage = (m) => {
        const e = JSON.parse(m.data as string) as { type: string };
        if (e.type === "output_audio_buffer.started") setSpeaking(true);
        if (e.type === "output_audio_buffer.stopped" || e.type === "output_audio_buffer.cleared") setSpeaking(false);
      };
      conn.onconnectionstatechange = () => {
        if (conn.connectionState === "failed" || conn.connectionState === "disconnected") hangUp();
      };
      const offer = await conn.createOffer();
      await conn.setLocalDescription(offer);
      const res = await fetch("/api/voice/openai/session", { method: "POST", body: offer.sdp, headers: { "Content-Type": "application/sdp" } });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't reach Martha.");
      await conn.setRemoteDescription({ type: "answer", sdp: await res.text() });
      setState("live");
    } catch (e) {
      hangUp();
      setError((e as Error).message);
      setState("error");
    }
  }

  async function ring() {
    setError("");
    setState("connecting");
    const res = await fetch("/api/voice/call", { method: "POST", body: JSON.stringify({ provider: "openai" }) });
    const data = (await res.json().catch(() => ({}))) as { error?: string; note?: string };
    if (res.ok) setState("ringing");
    else {
      setError(data.error ?? "Martha couldn't call.");
      setState("error");
    }
  }

  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-5 py-16 text-center">
      <audio ref={audio} autoPlay />
      <div className={`h-28 w-28 rounded-full border border-line transition-transform duration-300 ${state === "live" ? (speaking ? "scale-110 bg-white/20" : "scale-100 bg-white/10") : "bg-white/5"}`} />
      <p className="text-lg font-semibold">
        {state === "idle" && "Talk to Martha"}
        {state === "connecting" && "Connecting…"}
        {state === "live" && (speaking ? "Martha is talking" : "Listening")}
        {state === "ringing" && "Martha is calling your phone."}
        {state === "error" && "That didn't work."}
      </p>
      {state === "error" && <p className="text-sm text-muted">{error}</p>}
      {state === "live" ? (
        <button onClick={hangUp} className="rounded-full border border-line px-6 py-2 text-sm">
          Hang up
        </button>
      ) : (
        <div className="flex flex-col gap-3">
          <button onClick={() => void start()} disabled={state === "connecting"} className="rounded-full bg-white px-6 py-2 text-sm font-medium text-black disabled:opacity-50">
            Talk here
          </button>
          <button onClick={() => void ring()} disabled={state === "connecting"} className="rounded-full border border-line px-6 py-2 text-sm disabled:opacity-50">
            Ring my phone
          </button>
        </div>
      )}
      <p className="text-xs text-muted">New voice (trial). You can talk over her any time.</p>
    </div>
  );
}
