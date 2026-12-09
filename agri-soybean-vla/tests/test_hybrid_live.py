import base64
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image


@pytest.fixture
def live_module(monkeypatch):
    # The launcher runs from the repo root, where the camera receiver lives.
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    from agri_vla import hybrid_live

    return hybrid_live


def test_missing_cameras_use_black_images_and_empty_text_stays_empty(live_module):
    timestamp = 100
    photos = [None, SimpleNamespace(captured_at_us=timestamp, jpeg=b"camera two"), None]
    receiver = SimpleNamespace(get_frames=lambda: tuple(photos))
    calls = []

    def predict(payload, *, allow_empty_instruction):
        calls.append(payload)
        assert allow_empty_instruction
        return {"quantized_action": [2, 3, 0]}

    live = live_module.LiveInference(receiver, SimpleNamespace(predict=predict))
    live.infer_once()
    first = calls[0]
    assert first["instruction"] == ""
    assert live.result["captured_at_us"] == [None, str(timestamp), None]
    assert live.result["prediction"]["quantized_action"] == [2, 3, 0]
    assert first["images"][0] == first["images"][2]
    assert base64.b64decode(first["images"][1].split(",", 1)[1]) == b"camera two"
    raw_black = base64.b64decode(first["images"][0].split(",", 1)[1])
    with Image.open(BytesIO(raw_black)) as black:
        assert (black.mode, black.size, black.getextrema()) == ("RGB", (256, 256), ((0, 0), (0, 0), (0, 0)))

    photos[0] = SimpleNamespace(captured_at_us=timestamp + 1, jpeg=b"camera one")
    live.set_instruction("Tưới cả ba vùng mức 2.")
    live.infer_once()
    assert calls[1]["instruction"] == "Tưới cả ba vùng mức 2."
    assert calls[1]["images"][0] != first["images"][0]
    assert calls[1]["images"][1:] == first["images"][1:]
    assert live.result["captured_at_us"] == [str(timestamp + 1), str(timestamp), None]


def test_one_time_instruction_preserves_newer_submission_and_returns_to_empty(live_module):
    receiver = SimpleNamespace(get_frames=lambda: (None, None, None))
    command = "Tưới cả ba vùng mức 2."
    calls = []

    def predict(payload, *, allow_empty_instruction):
        calls.append(payload["instruction"])
        assert live.status_payload()["running_instruction"] == calls[-1]
        if len(calls) == 1:
            # The same command may be submitted again while the first cycle runs.
            live.set_instruction(command, once=True)
        return {"quantized_action": [2, 2, 2]}

    runtime = SimpleNamespace(predict=predict, status_payload=lambda: {"status": "ready"})
    live = live_module.LiveInference(receiver, runtime)
    live.set_instruction(command, once=True)
    live.infer_once()
    assert live.status_payload()["instruction"] == command
    live.infer_once()
    state = live.status_payload()
    assert state["instruction"] == "" and state["running_instruction"] is None
    assert state["result"]["instruction"] == command
    live.infer_once()
    assert calls == [command, command, ""]


def test_inference_keeps_ten_second_ticks_and_skips_an_overrun(live_module, monkeypatch):
    runtime = SimpleNamespace(load=lambda: None, status="ready")
    live = live_module.LiveInference(None, runtime)
    starts = []
    durations = iter([2, 14, 3])
    now = 0

    def infer_once():
        nonlocal now
        starts.append(now)
        now += next(durations)

    def wait(seconds):
        nonlocal now
        now += seconds

    monkeypatch.setattr(live_module, "time", SimpleNamespace(monotonic=lambda: now))
    monkeypatch.setattr(live, "infer_once", infer_once)
    live.run(SimpleNamespace(is_set=lambda: len(starts) >= 3, wait=wait))
    assert starts == [0, 10, 30]
