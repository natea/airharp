import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { Pt } from "./geometry";

export type ToTracker = { frame: ImageBitmap; time: number };
export type FromTracker =
  | { type: "ready"; delegate: "GPU" | "CPU" }
  | { type: "hands"; hands: Pt[][]; time: number }
  | { type: "error"; message: string };

const post = (message: FromTracker) => self.postMessage(message);
const base = new URL(import.meta.env.BASE_URL, self.location.origin).href;

// MediaPipe posts usage metrics to Google. Only allow requests to this app's own server.
const realFetch = self.fetch.bind(self);
self.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input, self.location.origin);
  if (url.origin !== self.location.origin) return Promise.reject(new TypeError(`Blocked request to ${url.host}`));
  return realFetch(input, init);
}) as typeof fetch;

async function load(delegate: "GPU" | "CPU") {
  const vision = await FilesetResolver.forVisionTasks(`${base}wasm`, true);
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate },
    // Without this, MediaPipe guesses from the browser's name whether OffscreenCanvas works. It guesses
    // wrong for Chrome on iPhone and reaches for `document`, which workers do not have.
    canvas: new OffscreenCanvas(1, 1),
    runningMode: "VIDEO",
    numHands: 2,
    minTrackingConfidence: 0.4,
  });
}

async function start() {
  let delegate: "GPU" | "CPU" = "GPU";
  const landmarker = await load("GPU").catch((error) => {
    console.warn("GPU hand tracking failed, using the CPU", error);
    delegate = "CPU";
    return load("CPU");
  });
  self.onmessage = ({ data: { frame, time } }: MessageEvent<ToTracker>) => {
    try {
      const aspect = frame.height / frame.width;
      const result = landmarker.detectForVideo(frame, time);
      // Mirror x so the picture behaves like a mirror, and put y on the same scale as x.
      const hands = result.landmarks.map((lm) => lm.map((p) => ({ x: 1 - p.x, y: p.y * aspect })));
      post({ type: "hands", hands, time });
    } catch (error) {
      post({ type: "error", message: String(error) });
    } finally {
      frame.close();
    }
  };
  post({ type: "ready", delegate });
}

start().catch((error) => post({ type: "error", message: String(error) }));
