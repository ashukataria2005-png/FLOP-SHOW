import { useState, useRef, useEffect, useCallback } from 'react';
import { AUDIO_BOOST_STORAGE_KEY } from '../../../utils/mediaUrl';

export type AudioBoostLevel = 100 | 200 | 300;

interface UseAudioBoosterOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  isEmbed: boolean;
  activeUrl: string;
}

function readSavedBoostLevel(): AudioBoostLevel {
  if (typeof window === 'undefined') return 100;
  try {
    const raw = Number(localStorage.getItem(AUDIO_BOOST_STORAGE_KEY));
    if (raw === 200 || raw === 300) return raw;
  } catch {}
  return 100;
}

/**
 * Web Audio API Gain Booster (100% -> 200% -> 300%) + Cross-Origin Iframe Max-Volume Bridge
 * - Native <video>/HLS: Routes audio through AudioContext -> GainNode (1.0/2.0/3.0) -> DynamicsCompressorNode
 *   to amplify quiet streams up to 3x without clipping.
 * - Cross-Origin <iframe>: Sends standard postMessage max-volume commands on load and displays a
 *   1-tap OSD helper banner when boosted.
 */
export function useAudioBooster({
  videoRef,
  iframeRef,
  isEmbed,
  activeUrl,
}: UseAudioBoosterOptions) {
  const [boostLevel, setBoostLevel] = useState<AudioBoostLevel>(() => readSavedBoostLevel());
  const [boostOsdMessage, setBoostOsdMessage] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const connectedVideoRef = useRef<HTMLVideoElement | null>(null);
  const osdTimerRef = useRef<number | null>(null);

  const showOsd = useCallback((msg: string) => {
    setBoostOsdMessage(msg);
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => {
      setBoostOsdMessage(null);
    }, 3500);
  }, []);

  // Ensure Web Audio Gain graph is wired for native <video> when boost > 100% or already attached
  const applyNativeGain = useCallback((level: AudioBoostLevel) => {
    const video = videoRef.current;
    if (!video || isEmbed) return;

    try {
      // Maximize HTML5 element volume when boosting
      if (level > 100 && video.volume < 1) {
        video.volume = 1;
        video.muted = false;
      }

      // If already connected to this exact video element, just update gain smoothly
      if (gainNodeRef.current && audioCtxRef.current && connectedVideoRef.current === video) {
        if (audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        gainNodeRef.current.gain.setTargetAtTime(level / 100, audioCtxRef.current.currentTime, 0.02);
        return;
      }

      // Only instantiate MediaElementAudioSourceNode when user actually boosts (> 100%)
      // so CORS-restricted third-party MP4s at 100% never get muted by Web Audio tainting.
      if (level <= 100) return;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      if (connectedVideoRef.current !== video) {
        try {
          sourceNodeRef.current?.disconnect();
        } catch {}
        const source = ctx.createMediaElementSource(video);
        const gainNode = ctx.createGain();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 20;
        compressor.ratio.value = 8;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.25;

        source.connect(gainNode);
        gainNode.connect(compressor);
        compressor.connect(ctx.destination);

        sourceNodeRef.current = source;
        gainNodeRef.current = gainNode;
        connectedVideoRef.current = video;
      }

      if (gainNodeRef.current) {
        gainNodeRef.current.gain.setTargetAtTime(level / 100, ctx.currentTime, 0.02);
      }
    } catch {
      // Gracefully fallback to native element volume if Web Audio API cannot attach
    }
  }, [videoRef, isEmbed]);

  // Send standard postMessage max-volume commands into embed iframes
  const sendIframeMaxVolume = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const payloads = [
      { type: 'volume', value: 1 },
      { type: 'setVolume', volume: 100 },
      { event: 'command', func: 'unMute', args: [] },
      { event: 'command', func: 'setVolume', args: [100] },
    ];
    for (const msg of payloads) {
      try {
        win.postMessage(msg, '*');
        win.postMessage(JSON.stringify(msg), '*');
      } catch {
        // Ignore cross-origin postMessage restriction
      }
    }
  }, [iframeRef]);

  // Re-apply native gain whenever boostLevel or activeUrl changes
  useEffect(() => {
    if (!isEmbed) {
      applyNativeGain(boostLevel);
    }
  }, [boostLevel, activeUrl, isEmbed, applyNativeGain]);

  // Cleanup AudioContext & OSD timer on unmount
  useEffect(() => {
    return () => {
      if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
      try {
        sourceNodeRef.current?.disconnect();
        gainNodeRef.current?.disconnect();
        if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
          audioCtxRef.current.close().catch(() => {});
        }
      } catch {}
    };
  }, []);

  const cycleBoostLevel = useCallback(() => {
    setBoostLevel((prev) => {
      const next: AudioBoostLevel = prev === 100 ? 200 : prev === 200 ? 300 : 100;
      try {
        localStorage.setItem(AUDIO_BOOST_STORAGE_KEY, String(next));
      } catch {}

      if (isEmbed) {
        sendIframeMaxVolume();
        if (next > 100) {
          showOsd(`Max Player Audio Set (${next}% target) • Use device media volume +`);
        } else {
          showOsd('Audio Boost: Normal (100%)');
        }
      } else {
        applyNativeGain(next);
        showOsd(next === 100 ? 'Audio Boost: Normal (100%)' : `Audio Boosted to ${next}%`);
      }

      return next;
    });
  }, [isEmbed, sendIframeMaxVolume, applyNativeGain, showOsd]);

  return {
    boostLevel,
    boostOsdMessage,
    cycleBoostLevel,
    sendIframeMaxVolume,
  };
}
