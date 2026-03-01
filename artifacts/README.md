## Export Artifacts

This folder contains JSON trace artifacts exported from the demos.

### 2D (Constrained Observation Lab)
- **Paper bundle (recommended):** `constrained_observation_paper_bundle_*.json`
  - Contains **both** `pre` (drift, no correction) and `post` (after correction) in one file.
- **Captured / last-run exports:** `constrained_observation_*.json`
  - Export of the most recent completed run (“slice event”) as recorded by the run recorder.

### 3D (constrained_observation_3d)
- `constrained_observation_3d_*.json`
  - Trace exports for Run A / Run B (mirrored depth) plus optional probe measurements.

## Active Slice
- The slice is considered active when `r > 0` (2D uses `r_obs > 0`).
- `sliceVisible` is exported using that exact rule.

## Metrics (where present)
- `rmseAll`: RMSE over all samples with numeric residuals
- `rmseActive`: RMSE over samples where the slice is active
- `maxAbsResidualAll`: max |residual| over all samples with numeric residuals
- `maxAbsResidualActive`: max |residual| over samples where the slice is active

## Where to look in the JSON
- Headline summary: `meta.summary`
- Full metric table: `meta.metrics`
- Time series: `samples` (or `pre.samples` / `post.samples` in the paper bundle)