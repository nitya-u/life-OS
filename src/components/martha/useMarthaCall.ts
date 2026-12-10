"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toolFollowUp } from "@/lib/voice/followup";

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
  const [caption, setCaption] = useState("");
  const [since, setSince] = useState<number | null>(null);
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
    setCaption("");
    setSince(null);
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
      // Timing for each turn: ms from when he stopped talking (or the call began) to the first time
      // each kind of event arrived. Sent to the server log after every reply, to find the slow step.
      let turn = 0;
      let t0 = performance.now();
      let marks: Record<string, number> = {};
      let toolNames: string[] = [];
      const report = () => {
        if (!Object.keys(marks).length) return;
        void fetch("/api/voice/timing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ turn, marks, tools: toolNames }), keepalive: true }).catch(() => {});
      };
      const followUp = toolFollowUp();
      events.onmessage = (m) => {
        const e = JSON.parse(m.data as string) as { type: string; delta?: string; transcript?: string; item_id?: string; item?: { id?: string; type?: string; name?: string } };
        // After a tool call finishes the model stays silent unless asked to carry on.
        if (followUp.onEvent(e) && events.readyState === "open") events.send(JSON.stringify({ type: "response.create" }));
        if (e.type === "input_audio_buffer.speech_stopped") {
          turn++;
          t0 = performance.now();
          marks = {};
          toolNames = [];
        }
        if (!(e.type in marks)) marks[e.type] = Math.round(performance.now() - t0);
        if (e.item?.name && e.item.type?.includes("mcp") && !toolNames.includes(e.item.name)) toolNames.push(e.item.name);
        if (e.type === "response.done") report();
        if (e.type === "response.created") setCaption("");
        if (e.type === "response.output_audio_transcript.delta" && e.delta) setCaption((c) => (c + e.delta).slice(-400));
        if (e.type === "response.output_audio_transcript.done" && e.transcript) setCaption(e.transcript.slice(-400));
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
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        console.error("Martha call failed", body.error);
        throw new Error(res.status === 503 ? (body.error ?? "Calls aren't set up yet.") : "Martha couldn't pick up just now. Try again in a moment.");
      }
      await conn.setRemoteDescription({ type: "answer", sdp: await res.text() });
      setSince(Date.now());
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

  return { state, error, speaking, muted, caption, since, start, hangUp, toggleMute };
}
