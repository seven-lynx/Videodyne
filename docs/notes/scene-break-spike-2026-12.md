# Scene-aware break scan, 2026-12

Measured 2026-12-25 on this Windows workstation (Node 24.18.1, ffmpeg 2026-10-04-git-a35c879992-full_build) against ten files from the owner's read-only `E:\Movies` and `E:\Shows` libraries. The desktop database was read read-only to choose the corpus; no media file, database or config directory was modified.

## Method

Each file was scanned twice, once with the whole file decoded and once with `-vf scale=160:-1`, combining `blackdetect` and `silencedetect` in one ffmpeg pass:

```text
ffmpeg -hide_banner -nostdin -i FILE -vf "blackdetect=d=0.3:pix_th=0.10" -af "silencedetect=noise=-35dB:d=0.5" -sn -f null -
```

The scaled pass adds `scale=160:-1` before `blackdetect`. The black thresholds are the same literal as `src/media.js:48`; the silence filter is `silencedetect` at `-35 dB` for at least `0.5 s`. A candidate point is the midpoint of a positive overlap between a black span and a silence span. Distances are to the equal nominal cuts from `breakSegments(D, 20)`, the defaults in `src/scheduler.js:303-306` and `src/db.js:341`.

All ten scans in each pass ran concurrently. Wall seconds per hour are elapsed time under that shared load; CPU seconds are the ffmpeg process's own user plus kernel time (`GetProcessTimes`), so the CPU column is the cost measure.

## Full pass, ten files

| Programme | Kind | Duration | Wall s/h | CPU s/h | CPU min/h | Black+silent candidates | Distance to nominal cut(s) (s) |
|---|---|---:|---:|---:|---:|---|---|
| It's Always Sunny S13E08 | sitcom | 18.5 min | 2034 | 1475 | 24.6 | 4: 175.3, 196.4, 511.3, 767.5 | 44.3* |
| Animal Control S05E11 | sitcom | 21.7 min | 1123 | 964 | 16.1 | 5: 0.5, 431.4, 955.7, 1266.1, 1302.5 | 220.1 |
| Scrubs (2026) S02E10 | sitcom | 21.6 min | 1199 | 1013 | 16.9 | 6: 0.5, 262.7, 748.6, 1255.3, 1286.2, 1294.3 | 101.2 |
| Tulsa King S04E06 | drama | 39.1 min | 1451 | 978 | 16.3 | 4: 0.5, 414.7, 2335.7, 2347.0 | 759.1 |
| Marshals S02E08 | drama | 42.6 min | 1080 | 1107 | 18.4 | 13: 0.5, 34.8, 39.5, 116.3, 148.1, 611.5, 1294.2, 1667.9, 1932.5, 2527.6, 2528.6, 2546.7, 2555.0 | 16.4* |
| You Were Never Really Here (2017) | film | 89.5 min | 676 | 582 | 9.7 | 30: 99.0, 101.0, 102.6, 139.8, 143.7, 147.4, 614.5, 614.8, 1698.9, 2175.8, 2177.1, 2855.7, 2856.9, 3928.3, 3931.1, 3933.8, 3934.8, 3935.6, 3936.4, 3938.2, 3952.0, 3954.5, 3963.0, 3965.7, 3968.5, 3969.8, 3970.4, 3974.5, 4911.6, 5358.5 | 356.8, 171.5, 51.9* |
| The Punisher: One Last Kill (2026) | film | 48.1 min | 1510 | 1160 | 19.3 | 8: 1.0, 8.5, 132.1, 366.1, 368.2, 370.5, 2728.0, 2882.9 | 1071.3 |
| Ghost in the Shell Arise: Border 1 (2013) | animation film | 58.1 min | 1173 | 1321 | 22.0 | 4: 408.8, 3184.4, 3459.5, 3482.2 | 753.0, 860.7 |
| X-Men '97 S01E01 | animation TV | 30.5 min | 1211 | 1051 | 17.5 | 4: 0.5, 71.8, 1708.9, 1829.6 | 793.8 |
| Tales from the Crypt S01E01 | old SD | 26.3 min | 293 | 140 | 2.3 | 4: 753.4, 958.7, 1495.5, 1549.2 | 36.7* |

`*` marks a nominal cut with a candidate within 90 seconds. Across the corpus: 4 of 13 nominal cuts (30.8%) qualify. The corpus totals 6.60 video hours; aggregate CPU is 104.4 CPU minutes, or 15.82 CPU minutes per video hour. Every individual file is above 1 CPU minute per video hour, from 2.33 (the 480p episode) to 24.58.

## Scaled pass

The same ten files were scanned with `scale=160:-1`. It found the same nearest candidate for all 13 nominal cuts (largest distance difference 0.021 s; the 90-second pass/fail result is identical). The full candidate list is not identical in 7 of 10 files: very short overlaps disappear, some neighbouring points shift by hundredths of a second, and one long cluster in `You Were Never Really Here` is split differently. The scaled pass is not cheaper in CPU: 123.6 CPU minutes total, or 18.72 CPU minutes per video hour, up from 15.82. Scaling runs after the full-resolution decode, so it adds a filter without avoiding the decode.

## Verdict

Both kill criteria are met:

- Cost: 10 of 10 files exceed 1 CPU minute per video hour, with a 15.82 CPU-minute-per-video-hour aggregate. The suggested scaled pass costs more, not less.
- Placement: only 4 of 13 nominal cuts (30.8%) have a black+silent candidate within 90 seconds, below half.

verdict: no-go

With no-go, steps 02 (`store-break-candidates`) and 03 (`snap-breaks-to-candidates`) are skipped.
