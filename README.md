# Air Harp

Draw glowing strings in midair with your webcam, then pluck them.

**Play it: https://natea.github.io/airharp/**

- Pinch thumb and index finger on both hands, pull apart, and let go to make a string. Longer is lower.
- Flick an index finger across a string to pluck it. Faster is louder.
- Press **B** for a ball you can hit around; it rings the strings it bounces off.
- **Z** undoes the last string, **C** clears them all.

Hand tracking runs in your browser with MediaPipe. Video never leaves your computer.

## Develop

```sh
bun install
bun run dev
bun test
```

Pushing to `main` deploys to GitHub Pages. Settings to tune are at the top of `src/harp.ts` and `src/ball.ts`.

Inspired by [an air harp by @sonicdeadhorse](https://www.instagram.com/reel/Df6dCTnMZkX/), made in TouchDesigner.
