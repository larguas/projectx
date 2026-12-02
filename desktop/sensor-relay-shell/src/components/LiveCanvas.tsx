import { useEffect, useMemo, useRef, useState } from "react";
import type { LiveFrame } from "../lib/api";
import { useT } from "../lib/i18n-context";
import { WebSocketShim } from "../lib/websocket";

const BUFFER = 300; // échantillons conservés par canal (fenêtre glissante)

/** Réduit une série à ``width`` points (moyennes) — utilisé pour le tracé. */
export function downsample(values: number[], width: number): number[] {
  if (width <= 0 || values.length === 0) return [];
  if (values.length <= width) return [...values];
  const out: number[] = [];
  for (let i = 0; i < width; i += 1) {
    const start = Math.floor((i * values.length) / width);
    const end = Math.max(start + 1, Math.floor(((i + 1) * values.length) / width));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += values[j];
    out.push(sum / (end - start));
  }
  return out;
}

export function LiveCanvas({ url, channels }: { url: string; channels: string[] }) {
  const { t } = useT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const buffers = useRef<Record<string, number[]>>({});
  const [closed, setClosed] = useState(false);
  // Canaux découverts sur la première trame si non fournis.
  const [auto, setAuto] = useState<string[]>([]);
  const chs = useMemo(() => (channels.length > 0 ? channels : auto), [channels, auto]);

  useEffect(() => {
    for (const ch of chs) buffers.current[ch] = [];
    let cancelled = false;
    let ws: Awaited<ReturnType<typeof WebSocketShim.connect>> | null = null;
    let raf = 0;
    void WebSocketShim.connect(url)
      .then((created) => {
        if (cancelled) {
          created.close();
          return;
        }
        ws = created;
        ws.onmessage = (event) => {
          handleFrame(String(event.data));
        };
        ws.onclose = () => setClosed(true);
      })
      .catch(() => setClosed(true));

    const handleFrame = (raw: string) => {
      const frame = JSON.parse(raw) as LiveFrame;
      if (chs.length === 0) {
        setAuto(Object.keys(frame.values)); // l'effet se relance avec les canaux découverts
        return;
      }
      for (const ch of chs) {
        const values = frame.values[ch];
        if (!values) continue;
        const buf = buffers.current[ch] ?? [];
        for (const v of values) buf.push(v);
        buffers.current[ch] = buf.slice(-BUFFER);
      }
      if (raf === 0) raf = requestAnimationFrame(draw);
    };

    const draw = () => {
      raf = 0;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const { width, height } = canvas;
      ctx.clearRect(0, 0, width, height);
      let min = Infinity;
      let max = -Infinity;
      for (const ch of chs) {
        for (const v of buffers.current[ch] ?? []) {
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
      if (!Number.isFinite(min)) return;
      const span = Math.max(1, max - min);
      chs.forEach((ch, idx) => {
        const series = downsample(buffers.current[ch] ?? [], width);
        ctx.strokeStyle = `hsl(${(idx * 47) % 360} 80% 55%)`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        series.forEach((v, i) => {
          const x = (i / Math.max(1, series.length - 1)) * width;
          const y = height - ((v - min) / span) * (height - 8) - 4;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      });
    };

    return () => {
      cancelled = true;
      if (raf !== 0) cancelAnimationFrame(raf);
      ws?.close();
    };
  }, [url, chs]);

  if (closed) {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("rec.no_session")}</p>;
  }
  return (
    <div>
      <canvas
        ref={canvasRef}
        width={720}
        height={220}
        role="img"
        aria-label={t("rec.live")}
        className="h-52 w-full rounded border border-zinc-300 bg-white dark:border-zinc-800 dark:bg-zinc-950"
      />
      {chs.length > 0 && (
        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
          {t("rec.channels")} : {chs.join(", ")}
        </p>
      )}
    </div>
  );
}
