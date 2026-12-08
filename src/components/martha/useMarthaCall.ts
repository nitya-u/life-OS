"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type CallState = "idle" | "connecting" | "live" | "error";

/**
 * A live voice call with Martha (OpenAI Realtime over WebRTC) straight from the browser:
 * no phone line. The SDP goes through Haven, so the browser never holds a key.
 * `onTurnDone` fires after each of Martha's replies (e.g. to refresh what's on screen).
 */
export function useMarthaCall(onTurnDone?: () => void) {
  const [state, setState] = useState<CallState>("idle");
  const [error, setError] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const turnDone = useRef(onTurnDone);
  useEffect(() => {
    turnDone.current = onTurnDone;
  }, [onTurnDone]);

  const hangUp = useCallback(() => {
    pc.current?.close();
    pc.current = null;
    mic.current?.getTracks().forEach((t) => t.stop());
    mic.current = null;
    if (audio.current) {
      audio.current.srcObject = null;
      audio.current.remove();
      audio.current = null;
    }
    setSpeaking(false);
    setMuted(false);
    setState("idle");
  }, []);

  useEffect(() => hangUp, [hangUp]);

  const start = useCallback(async () => {
    if (pc.current) return;
    setError("");
    setState("connecting");
    try {
      const conn = new RTCPeerConnection();
      pc.current = conn;
      const el = document.createElement("audio");
      el.autoplay = true;
      audio.current = el;
      conn.ontrack = (e) => {
        el.srcObject = e.streams[0];
      };
      mic.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      mic.current.getTracks().forEach((t) => conn.addTrack(t, mic.current!));
      const events = conn.createDataChannel("oai-events");
      events.onmessage = (m) => {
        const e = JSON.parse(m.data as string) as { type: string };
        if (e.type === "output_audio_buffer.started") setSpeaking(true);
        if (e.type === "output_audio_buffer.stopped" || e.type === "output_audio_buffer.cleared") setSpeaking(false);
        if (e.type === "response.done") turnDone.current?.();
      };
      conn.onconnectionstatechange = () => {
        if (conn.connectionState === "failed" || conn.connectionState === "disconnected" || conn.connectionState === "closed") hangUp();
      };
      const offer = await conn.createOffer();
      await conn.setLocalDescription(offer);
      const res = await fetch("/api/voice/openai/session", { method: "POST", body: offer.sdp, headers: { "Content-Type": "application/sdp" } });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't reach Martha.");
      await conn.setRemoteDescription({ type: "answer", sdp: await res.text() });
      setState("live");
    } catch (e) {
      hangUp();
      const msg = (e as Error).name === "NotAllowedError" ? "Haven needs microphone access for calls. Allow it in the browser and try again." : (e as Error).message;
      setError(msg);
      setState("error");
    }
  }, [hangUp]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    mic.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  }, [muted]);

  return { state, error, speaking, muted, start, hangUp, toggleMute };
}
