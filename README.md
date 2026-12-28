# AgriVLA

AgriVLA uses **SmolVLA** to predict irrigation levels for three soybean plots. It combines one camera image per plot with a typed or spoken instruction in English or Vietnamese.

The output is one level per plot in camera order. Levels range from `0` (off) to `3` (high). For example, `[0, 1, 3]` means **off, low, high**.

## Run native SmolVLA on CUDA

Run from the repository root on a prepared Linux host on a trusted network.

```bash
AGRI_DEVICE=cuda AGRI_MQTT_ENABLED=0 bash agri-soybean-vla/deploy_web_v2.sh --gateway-bind 0.0.0.0
```

Open [the dashboard](http://127.0.0.1:8002), wait for **READY**, enter *“Water all three gardens at level 2”* and press **Enter**. The expected output is `[2, 2, 2]` (medium).

The [Web V2 launcher](agri-soybean-vla/deploy_web_v2.sh) loads the **native SmolVLA checkpoint at step 9,000** on CUDA. The command opens the camera gateway on all interfaces at port `8765`, keeps the dashboard local, and disables MQTT.

**First-time setup.** With Python 3.12 installed, run `bash agri-soybean-vla/scripts/setup.sh --mode train` to create `.venv-train` and install LeRobot. The repo includes the LoRA adapter. Supply these offline assets under `agri-soybean-vla/` separately.

- `.cache/models/` — SmolVLA and SmolVLM2 weights
- `models/prepared/wording_v1/` — prepared model bundle
- `data/lerobot/wording_v1/full/` — training statistics and schema

## How it works

1. Cameras POST JPEGs to `/frames/cam1`, `/frames/cam2`, and `/frames/cam3` with an `X-Captured-At-Us` timestamp.
2. Every 10 seconds, SmolVLA reads the active instruction and latest three images. It assumes all valves start closed.
3. The server converts three continuous predictions to integer levels from 0 to 3 and displays them.
4. To publish to CoreIoT, install `paho-mqtt`, set `AGRI_MQTT_TOKEN`, and remove `AGRI_MQTT_ENABLED=0` from the command.

> **Research prototype.** Labels come from wilt scores and instruction rules. Water volumes are uncalibrated. Missing frames default to black images. Clearing the instruction pauses predictions without closing valves.

## Repository map

| Component | Purpose |
| --- | --- |
| [Camera gateway](gateway/gateway_receive.py) | Receives and stores the latest frames. |
| [Speech](speech/README.md) | Uses Whisper for language detection and Zipformer for transcription. |
| [Dataset and training](agri-soybean-vla/README.md) | Builds bilingual examples, exports LeRobot datasets, and fine-tunes the action expert with LoRA. |
| [Evaluation](agri-soybean-vla/src/agri_vla/evaluation.py) | Measures per-plot accuracy, exact three-plot matches, and unintended watering. |
| [Live server](agri-soybean-vla/src/agri_vla/hybrid_live.py) and [web UI](agri-soybean-vla/src/agri_vla/web/) | Coordinate camera input, instructions, and predictions. |
| [CoreIoT rules](agri-soybean-vla/configs/coreiot/) | Convert MQTT telemetry into a `setActionVector` device call. |
| [Tests](agri-soybean-vla/tests/) | Check data processing, training, and inference behavior. |

[deploy_web.sh](agri-soybean-vla/deploy_web.sh) runs the older [Hybrid runtime](agri-soybean-vla/src/agri_vla/hybrid_deploy.py) on CPU. It predicts wilt and instruction type separately, then applies irrigation rules. Web V2 predicts actions directly. The root [scripts/](scripts/) directory contains a separate LIBERO robot simulation demo.