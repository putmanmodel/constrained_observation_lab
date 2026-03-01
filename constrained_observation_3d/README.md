# constrained_observation_3d

Minimal Three.js + TypeScript demo of the same Flatland slice experiment, now rendered in 3D.

## What it shows

- A sphere moving along `z(t) = z0 + v * t`
- A fixed plane at `z = 0`
- The intersection circle on the plane with radius:

`r(t) = sqrt(max(0, R^2 - z(t)^2))`

## Run

```bash
npm install
npm run dev
```

Build:

```bash
npm run build
```

## Controls

- Play / Pause
- Reset
- Speed
- `R`, `z0`, `v`
- Toggle between:
  - full 3D truth
  - slice-only 2D view

Orbit controls are enabled in the full 3D view.
