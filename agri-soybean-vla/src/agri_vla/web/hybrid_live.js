const $ = (id) => document.getElementById(id);
const instruction = $("instruction");
const levels = ["OFF", "LOW", "MEDIUM", "HIGH"];
const clock = new Intl.DateTimeFormat("vi-VN", { timeStyle: "medium" });
let savedResultTime = null;
let editVersion = 0;
let savedVersion = 0;
let saves = Promise.resolve();

const cameras = [1, 2, 3].map((number) => {
  const card = document.createElement("article");
  card.className = "zone-card";
  card.innerHTML = `
    <div class="drop-zone camera-feed">
      <img alt="Camera vùng ${number}" hidden>
      <span class="placeholder">N/A</span>
    </div>
    <div class="zone-meta"><strong>Vùng ${number}</strong><time></time></div>`;
  $("cameraZones").append(card);
  return {
    number,
    image: card.querySelector("img"),
    placeholder: card.querySelector(".placeholder"),
    time: card.querySelector("time"),
    timestamp: null,
  };
});

async function fetchJson(path, options) {
  const response = await fetch(path, { cache: "no-store", ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function clearFrame(camera) {
  URL.revokeObjectURL(camera.image.src);
  camera.timestamp = null;
  camera.image.removeAttribute("src");
  camera.image.hidden = true;
  camera.placeholder.hidden = false;
  camera.time.textContent = "";
  camera.time.removeAttribute("datetime");
}

async function showFrame(camera, timestamp) {
  if (timestamp === camera.timestamp) return;
  if (timestamp === null) {
    clearFrame(camera);
    return;
  }

  try {
    const response = await fetch(`/frames/cam${camera.number}`, { cache: "no-store" });
    if (!response.ok || response.status === 204) {
      clearFrame(camera);
      return;
    }
    const capturedAt = new Date(Number(response.headers.get("X-Captured-At-Us")) / 1000);
    const image = await response.blob();
    URL.revokeObjectURL(camera.image.src);
    camera.timestamp = response.headers.get("X-Captured-At-Us");
    camera.image.onload = () => {
      camera.image.hidden = false;
      camera.placeholder.hidden = true;
      camera.time.dateTime = capturedAt.toISOString();
      camera.time.textContent = clock.format(capturedAt);
    };
    camera.image.onerror = () => clearFrame(camera);
    camera.image.src = URL.createObjectURL(image);
  } catch {
    clearFrame(camera);
  }
}

function missingZones(timestamps) {
  return cameras.filter(({ number }) => timestamps[number - 1] === null).map(({ number }) => number);
}

function showResult(result) {
  if (!result) {
    if (savedResultTime === null) return;
    savedResultTime = null;
    $("quantizedAction").textContent = "N/A";
    $("predictedRequest").textContent = "N/A";
    $("usedInstruction").textContent = "N/A";
    $("resultTime").hidden = true;
    $("valveResults").hidden = true;
    return;
  }
  if (savedResultTime === result.completed_at_ms) return;
  savedResultTime = result.completed_at_ms;
  const prediction = result.prediction;
  const actions = prediction.quantized_action;
  $("quantizedAction").textContent = `[${actions.join(", ")}]`;
  $("predictedRequest").textContent = prediction.request_id;
  $("usedInstruction").textContent = result.instruction || "(trống)";
  const missing = missingZones(result.captured_at_us);
  const fallback = missing.length ? ` · Dùng ảnh đen ở vùng ${missing.join(", ")}` : "";
  $("resultTime").textContent = `${clock.format(result.completed_at_ms)} · ${(result.elapsed_ms / 1000).toFixed(2)} giây suy luận${fallback}`;
  $("resultTime").hidden = false;

  const cards = actions.map((action, index) => {
    const card = document.createElement("article");
    card.className = `valve ${action > 0 ? "open" : ""}`;
    const heading = document.createElement("h3");
    heading.textContent = `Vùng ${index + 1}`;
    const level = document.createElement("div");
    level.className = "level";
    level.textContent = `${levels[action]} · ${action}`;
    const wilt = document.createElement("p");
    wilt.textContent = `Héo dự đoán ${prediction.predicted_wilt[index]}/4`;
    card.append(heading, level, wilt);
    return card;
  });
  $("valveResults").replaceChildren(...cards);
  $("valveResults").hidden = false;
}

function showStatus(element, message) {
  if (element.textContent !== message) element.textContent = message;
}

async function poll() {
  const version = editVersion;
  const modelStatus = $("modelStatus");
  try {
    const state = await fetchJson("/api/live");
    const { model, frames } = state;
    const missing = missingZones(frames);
    await Promise.all(cameras.map((camera, index) => showFrame(camera, frames[index])));
    showStatus($("cameraStatus"), missing.length ? `Dùng ảnh đen cho vùng ${missing.join(", ")}.` : "Đã nhận đủ ba camera.");
    modelStatus.className = `status ${model.status}`;
    showStatus(modelStatus.querySelector("span"), model.status === "ready" ? "Model sẵn sàng" :
      model.status === "error" ? "Model tải lỗi" : "Đang tải model");

    let cycleMessage = `Suy luận tự động mỗi ${state.interval_seconds} giây.`;
    if (model.error || state.error) cycleMessage = model.error || state.error;
    else if (model.status !== "ready") cycleMessage = "Đang chờ model.";
    else if (state.running) cycleMessage = "Đang suy luận…";
    showStatus($("cycleStatus"), cycleMessage);

    if (version === editVersion && version === savedVersion && document.activeElement !== instruction) {
      if (instruction.value !== state.instruction) instruction.value = state.instruction;
    }
    instruction.disabled = false;
    showResult(state.result);
  } catch (error) {
    modelStatus.className = "status error";
    showStatus(modelStatus.querySelector("span"), "Backend mất kết nối");
    showStatus($("cycleStatus"), error.message);
  } finally {
    setTimeout(poll, 1000);
  }
}

instruction.addEventListener("input", () => {
  const version = ++editVersion;
  const value = instruction.value;
  const errorMessage = $("instructionError");
  saves = saves.then(async () => {
    if (version !== editVersion) return;
    try {
      await fetchJson("/api/instruction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction: value }),
      });
      savedVersion = version;
      errorMessage.hidden = true;
    } catch (error) {
      errorMessage.textContent = `Chưa lưu được câu lệnh. ${error.message}`;
      errorMessage.hidden = false;
    }
  });
});

poll();
