import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { clockLabel } from "./names.js";
import { drawFrame, frameIndexAt } from "./video.js";

// 움직이는 GIF·WebP의 재생기 (<video>는 GIF·WebP를 틀지 못한다. 2026-12-09).
// 영상의 재생기처럼 pause·currentTime·duration·scrollIntoView를 내놓아 화면의 직접 담기·시각 누르기가 그대로 쓴다.
// currentTime은 지금 보이는 장면이 시작하는 시각이다 (같은 장면을 두 번 담지 않게). 한 장면씩 옮기기는 stepFrame (장면마다 길이가 달라서)
export default function ImagePlayer({ ref, source, onTime }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const reported = useRef(-1);
  const drawing = useRef({ busy: false, want: -1, shown: -1 });
  const duration = source?.duration ?? 0;

  const frameStart = (t) => (source ? source.frames[Math.max(0, frameIndexAt(source, t))] : 0);

  function moveTo(t) {
    const next = Math.max(0, Math.min(duration, t));
    timeRef.current = next;
    setTime(next);
    // 화면의 "지금"은 장면이 바뀔 때만 알린다 (재생하는 동안 화면 전체를 자주 다시 그리지 않게)
    const start = frameStart(next);
    if (start !== reported.current) {
      reported.current = start;
      onTime?.(start);
    }
  }

  function play(on) {
    playingRef.current = on;
    setPlaying(on);
  }

  useImperativeHandle(ref, () => ({
    pause: () => play(false),
    get currentTime() {
      return frameStart(timeRef.current);
    },
    set currentTime(t) {
      moveTo(t);
    },
    get duration() {
      return duration;
    },
    stepFrame(direction) {
      play(false);
      if (!source) return;
      const index = Math.max(0, Math.min(source.frames.length - 1, frameIndexAt(source, timeRef.current) + direction));
      moveTo(source.frames[index]);
    },
    scrollIntoView: (options) => wrapRef.current?.scrollIntoView(options),
  }));

  // 보일 장면이 바뀌면 그린다. 그리는 동안 또 바뀌면 끝난 뒤 마지막 것만 그린다
  useEffect(() => {
    if (!source) return;
    const state = drawing.current;
    state.want = frameIndexAt(source, time);
    if (state.busy) return;
    state.busy = true;
    (async () => {
      try {
        while (state.want >= 0 && state.want !== state.shown && canvasRef.current) {
          const index = state.want;
          await drawFrame(source, index, canvasRef.current.getContext("2d"));
          state.shown = index;
        }
      } catch {
        // 다른 파일을 열어 닫힌 뒤에 온 것
      } finally {
        state.busy = false;
      }
    })();
  }, [source, time]);

  // 재생: 실제 흐른 시간만큼 옮긴다. 끝에 닿으면 멈춘다 (끝에서 다시 누르면 처음부터)
  useEffect(() => {
    if (!playing) return;
    const from = performance.now();
    const base = timeRef.current >= duration ? 0 : timeRef.current;
    let frame = requestAnimationFrame(function tick(now) {
      if (!playingRef.current) return;
      const t = base + (now - from) / 1000;
      moveTo(t);
      if (t >= duration) play(false);
      else frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
    // moveTo·play는 ref와 그때의 source만 쓴다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, duration]);

  if (!source) return <div className="vf-player vf-player-wait">여는 중…</div>;
  return (
    <div ref={wrapRef}>
      <canvas ref={canvasRef} className="vf-player vf-player-image" width={source.width} height={source.height} onClick={() => play(!playing)} />
      <div className="vf-image-bar">
        <button type="button" className="secondary" onClick={() => play(!playing)}>
          {playing ? "멈춤" : "재생"}
        </button>
        <input
          type="range"
          min="0"
          max={duration}
          step="any"
          value={time}
          aria-label="재생 위치"
          onChange={(event) => {
            play(false);
            moveTo(Number(event.target.value));
          }}
        />
        <span className="vf-muted vf-now">
          {clockLabel(frameStart(time))} / {clockLabel(duration)}
        </span>
      </div>
    </div>
  );
}
