# AgriVLA → CoreIoT → YOLO UNO · 01/12/2026

## Kết quả kiểm trên máy deploy

- Backend đang chạy thực tế ở `127.0.0.1:8000`. `GET /api/status` trả HTTP 200, model `agrivla-wording-v1-full-train-refit-research-v1`, CPU, MQTT `connected`, `pending=0`. Publisher đang dùng là `src/agri_vla/coreiot.py` được gọi bởi `hybrid_deploy.py` từ `POST /api/infer`. `X-Request-ID` và MQTT `inference_id` cùng một ID. Credential đến từ biến môi trường hoặc file token local, chỉ tên broker và trạng thái được log. [Trạng thái thật](reports/coreiot-e2e-20261201/live-ai-status.json)
- Tái dùng publisher nguyên trạng. `deploy_web.sh` với broker loopback và ảnh gốc VALID đã gửi đúng một gói JSON có `ts`, `values.zone1`, `zone2`, `zone3`, `action_vector`, `inference_id` theo thứ tự. Ba kết quả dưới đây nhận MQTT PUBACK. Giữa lượt 1 và 2, chủ động ngắt broker loopback, lượt 2 vẫn trả HTTP thành công, vào hàng chờ rồi được gửi khi broker nối lại. Đây là kiểm publisher thật với broker thử. [Log HTTP/MQTT](reports/coreiot-e2e-20261201/publisher-wire.log)

| Vector | Fixture VALID | Trace của lượt thử |
|---|---|---|
| `[0,2,3]` | `pair_a12fd3db5ee299cd69f6e3e8_en` | `b94b38daa4b2477e8a04ff302145b01b` |
| `[3,0,1]` | `pair_e6824785315441c7195248b1_vi` | `41d229dd900842db975caf2245463803` |
| `[0,0,0]` | `pair_343b40930dcc3929d21c6814_vi` | `9ba53cb907334d40a23f58251d480e67` |

## Firmware

Nhánh `feat/unify-to-mqtt` tại `a78cd0c1f831083bd0db5a4bbc9321ebfd2500e8` chỉ gọi cập nhật LCD từ input Serial. Firmware trong repo cũ đăng nhập MQTT và gửi telemetry nhưng chưa có `RPC_Subscribe` cho `setActionVector`. Phiên bản nạp trên board thật vẫn cần kiểm qua serial. [Source firmware trên GitHub](https://github.com/archeswyrt/AgriVLAConnect/blob/a78cd0c1f831083bd0db5a4bbc9321ebfd2500e8/src/main.cpp)

[Bản vá `yolo-lcd-rpc.patch`](configs/coreiot/yolo-lcd-rpc.patch) áp dụng lên đúng commit trên, sửa `src/main.cpp` và `platformio.ini`. Firmware giữ đầu vào Serial đang có và thêm callback `setActionVector`. Callback chấp nhận đúng ba số nguyên 0–3, trả `invalid_vector` cho input sai, `busy` khi slot đã có lệnh, hoặc `queued` khi giữ được vector. Vòng `loop()` áp dụng vector lên LCD sau callback, in `[LCD] Applied action_vector=[…]`, và gửi **một** frame telemetry gồm `zone1_level`, `zone2_level`, `zone3_level` và cờ active của cả ba vùng. Khi reconnect, đăng ký lại RPC một lần cho phiên mới và gửi trạng thái hiện tại. Patch không chứa credential.

Đã build toàn bộ firmware target `yolo_uno` ESP32-S3. Platform nổi từ GitHub tải `espressif32` 9.0.0 và bị lỗi ở SDK ThingsBoard cũ với mbedTLS. Pin `espressif32@6.12.0` build thành công, 49.908 B RAM và 978.461 B flash theo PlatformIO. Parser trong firmware cũng qua 10 ca với ArduinoJson thật. **Chưa flash.** Windows chỉ hiện COM3/COM4 dạng Bluetooth, và WSL chưa thấy cổng serial của board. [Build thành công](reports/coreiot-e2e-20261201/firmware-build-pinned.log) · [Kiểm parser](reports/coreiot-e2e-20261201/firmware-parser.log)

## Rule Chain và bản sao trước khi chỉnh

CoreIoT trả HTTP **401** ở `/api/auth/user` và metadata của cả `AI_Server` (`fd10e430-ece3-11f1-8cb1-23c5ff51d6f6`) và `Yolo_Uno` (`cebed420-ece3-11f1-8cb1-23c5ff51d6f6`) trong phiên này. Token MQTT xác thực device và quyền tenant qua REST là hai credential khác nhau. **Chưa xuất được bản thật và chưa chỉnh node nào trên CoreIoT.** [Xác thực REST ThingsBoard](https://thingsboard.io/docs/reference/rest-api/)

Đã chuẩn bị bộ xuất chỉ đọc để dùng trực tiếp khi có credential tenant được lưu trong file riêng. File credential chứa một dòng `Bearer …` hoặc `ApiKey …`. Lệnh nhận đường dẫn file, ghi bản chain và node metadata đúng hai ID, rồi tạo `SHA256SUMS` trong thư mục mới. Đã kiểm bằng response fixture việc giữ nguyên byte, đủ bốn checksum và không tạo thư mục nếu đọc bị chặn. [Mã xuất](src/agri_vla/coreiot_backup.py)

```bash
cd /home/hanhpham/agriVLA
agri-soybean-vla/.venv-train/bin/python -B -m agri_vla.coreiot_backup \
  --auth-file /path/to/private-coreiot-rest-auth \
  --output agri-soybean-vla/reports/coreiot-e2e-20261201/coreiot-before
```

Sau khi đã xác minh bản xuất gốc và UUID của device đích, cấu hình cần áp dụng theo sơ đồ người dùng cung cấp là:

| Chain · node | Thay đổi đã chuẩn bị |
|---|---|
| `AI_Server · Filter` | Chọn JavaScript. [Script](configs/coreiot/ai_filter.js) chỉ cho `POST_TELEMETRY_REQUEST` từ `metadata.deviceName == AI_SERVER_DATN26`. Đọc msg phẳng hoặc `msg.values`, giữ `0`, yêu cầu đúng kiểu số nguyên 0–3 và đối chiếu `action_vector` nếu có. `True` đi tiếp Router. |
| `AI_Server · Router` | Giữ Change Originator loại DEVICE với tên `YOLO_UNO_DATN26`. Đọc **originator UUID** của debug event sau Router để đối chiếu với entity thật. `metadata.deviceName` có thể vẫn là nguồn AI. |
| `AI_Server · Script` | Chọn JavaScript. [Script](configs/coreiot/ai_to_rpc.js) tạo `setActionVector` và `params.action_vector` từ ba field. `msgType=RPC_CALL_FROM_SERVER_TO_DEVICE`, `oneway='false'`, `persistent='false'`, `retries='0'`. Giữ `inference_id` và vector trong metadata để log cả khi msg bị thay bằng reply. |
| `AI_Server · AI_output` | RPC Call Request 60 giây. Gỡ cạnh **Success → Forward to Yolo_Uno** để AI phát RPC qua đúng một node. Nối `Success` và `Failure` vào hai Log node có tên riêng, dùng [script log](configs/coreiot/rpc_result_log.js). |
| `Yolo_Uno · Script Filter` | Chọn JavaScript. [Script](configs/coreiot/yolo_rpc_filter.js) kiểm đúng loại RPC, đúng method và ba số nguyên 0–3. Nhánh này dùng cho RPC trực tiếp từ UI/REST; giữ nguyên đường lưu telemetry ESP32. |

Đã chạy các script JavaScript trong Duktape cục bộ. Ba vector hợp lệ đi qua cả dạng phẳng lẫn bọc timestamp. Nhánh AI từ chối chuỗi số, boolean, thiếu vùng, ngoài miền, số lẻ, vector sai và nguồn/loại message sai. Các fixture ACK phân biệt `queued`, `busy`, `invalid_vector` và `TIMEOUT`. [Receipt JavaScript](reports/coreiot-e2e-20261201/rule-scripts.log) · [Change Originator](https://thingsboard.io/docs/reference/rule-engine/nodes/transformation/change-originator/) · [RPC Call Request](https://thingsboard.io/docs/reference/rule-engine/nodes/action/rpc-call-request/)

## Điều kiện chốt end-to-end

1. Sau khi xác định đúng board đang ở chế độ LCD, dùng RPC hai chiều trực tiếp đến `YOLO_UNO_DATN26` với `{"method":"setActionVector","params":{"action_vector":[0,2,3]}}`. Cần một reply `queued`, một dòng `[LCD] Applied action_vector=[0,2,3]` và frame `zone1_level=0`, `zone2_level=2`, `zone3_level=3`. [RPC hai chiều](https://thingsboard.io/docs/user-guide/command-and-control/)
2. Chạy ba fixture AI theo thứ tự trên. Với mỗi `inference_id`, lấy đủ log phát MQTT, debug originator sau Router, vector ngay trước `AI_output`, RPC reply, log serial `Applied` và frame ba `zone*_level`. Ca `[0,0,0]` xác nhận số 0 qua được chuỗi. Ca thiếu vùng hoặc kiểu chuỗi phải có `Filter False` và không đi vào `AI_output`. Lặp lại sau khi **ESP32** reconnect và đăng ký RPC.
3. `puback` là broker nhận MQTT; `queued` là firmware giữ lệnh; `Applied` và telemetry khớp mới chứng minh LCD cập nhật. Nếu cần phát lại một lần suy luận, đối chiếu `inference_id` với log `AI_output` và trạng thái thiết bị trước, giữ ID gốc. Script JS không có kho ID bền và publisher QoS 1 có thể phát lại gói MQTT. Trước khi bật retry RPC, phải đo ca gửi lại cùng ID và xác minh không có hai lần apply. Lượt local hiện tại chỉ kiểm reconnect publisher, chưa chứng minh loại trùng hoặc reconnect ESP32.
