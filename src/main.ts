import { HarpAudio } from "./audio";
import { Ball } from "./ball";
import { Harp, type Pluck } from "./harp";
import { Renderer } from "./render";
import type { FromTracker, ToTracker } from "./tracker.worker";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>("camera");
const startButton = $<HTMLButtonElement>("start");
const status = $("status");
const help = $("help");

const harp = new Harp();
let ball: Ball | null = null;
const renderer = new Renderer($<HTMLCanvasElement>("stage"), video);

// For checking and tuning from the browser console.
const stats = { plucks: 0, frames: 0, trackingMs: 0, delegate: "" };
Object.assign(window, { harp, stats });

function loadTracker(onHands: (data: Extract<FromTracker, { type: "hands" }>) => void) {
  const worker = new Worker(new URL("./tracker.worker.ts", import.meta.url), { type: "module" });
  return new Promise<Worker>((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message || "The hand tracker could not load."));
    worker.onmessage = ({ data }: MessageEvent<FromTracker>) => {
      if (data.type === "hands") onHands(data);
      else if (data.type === "ready") {
        stats.delegate = data.delegate;
        resolve(worker);
      } else {
        reject(new Error(data.message));
        showError(`Hand tracking stopped: ${data.message}`);
      }
    };
  });
}

function showError(message: string) {
  status.textContent = message;
  $("intro").hidden = false;
  startButton.disabled = false;
  // A fresh page is the cleanest way to release the camera, tracker and audio.
  startButton.textContent = "Reload";
  startButton.onclick = () => location.reload();
}

function explain(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "Camera access is blocked. Allow it in the address bar, then reload.";
  if (name === "NotFoundError") return "No camera found. Connect one, then reload.";
  if (name === "NotReadableError") return "Another app is using the camera. Close it, then reload.";
  return error instanceof Error ? error.message : String(error);
}

async function start() {
  startButton.disabled = true;
  status.textContent = "Loading hand tracking…";
  const audio = new HarpAudio();
  let busy = false;
  const sound = (pluck: Pluck) => {
    stats.plucks++;
    audio.play(pluck);
    renderer.burst(pluck);
  };

  try {
    // Must happen inside the click, or the browser keeps the sound off.
    await audio.resume();
    const [stream, worker] = await Promise.all([
      navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } },
      }),
      loadTracker(({ hands, time }) => {
        busy = false;
        // The first frame is slow: the browser compiles the tracker's GPU code for it.
        if (stats.frames++ === 0) help.textContent = "Pinch with both hands, pull them apart, then let go.";
        stats.trackingMs += (performance.now() - time - stats.trackingMs) * 0.1;
        // Play here rather than on the next paint, to save up to a frame of delay.
        harp.update(hands, time).forEach(sound);
        ball?.setHands(harp.hands, performance.now());
        help.hidden = harp.strings.length > 0;
      }),
    ]);
    video.srcObject = stream;
    await video.play();
    $("intro").hidden = true;
    $("controls").hidden = false;
    help.hidden = false;

    let lastFrame = -1;
    const loop = async () => {
      requestAnimationFrame(loop);
      const now = performance.now();
      ball?.update(harp, renderer.bounds, now).forEach(sound);
      renderer.draw(harp, ball, now);
      if (busy || video.readyState < 2 || video.currentTime === lastFrame) return;
      busy = true;
      lastFrame = video.currentTime;
      const time = performance.now();
      try {
        const frame = await createImageBitmap(video);
        worker.postMessage({ frame, time } satisfies ToTracker, [frame]);
      } catch {
        busy = false; // The camera had no frame ready; try the next one.
      }
    };
    loop();
  } catch (error) {
    console.error(error);
    showError(explain(error));
  }
}

function toggleBall() {
  ball = ball ? null : new Ball(renderer.bounds, performance.now());
  $("ball").setAttribute("aria-pressed", String(ball !== null));
  Object.assign(window, { ball });
}

startButton.onclick = start;
$("ball").onclick = toggleBall;
$("undo").onclick = () => harp.undo();
$("clear").onclick = () => harp.clear();
window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "b" && !e.repeat && !$("controls").hidden) toggleBall();
  if (e.key === "z") harp.undo();
  if (e.key === "c") harp.clear();
});
