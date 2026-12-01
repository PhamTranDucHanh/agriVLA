# Deploy web Hybrid và gửi kết quả lên Core IoT

## Chạy trên máy hiện tại

```bash
cd /home/hanhpham/agriVLA
bash agri-soybean-vla/deploy_web.sh
```

Mở `http://127.0.0.1:8000`, đợi model sẵn sàng, chọn ảnh theo vùng 1, 2, 3 và nhập lệnh. Mỗi lần suy luận thành công, web hiển thị kết quả từ Hybrid Full TRAIN và backend xếp đúng vector đó vào MQTT. Trọng số vẫn là `full-train-hybrid-refit-v1/best`. Nếu web đang chạy bằng phiên bản trước, dừng phiên đó bằng `Ctrl+C` rồi mở lại.

Trên máy hiện tại, Paho MQTT 2.1.0 đã được cài trong `.venv-train`. Token nằm trong file cục bộ `agri-soybean-vla/.coreiot-token` với quyền `600`, được Git bỏ qua. Backend dùng token làm username MQTT. Host mặc định là `app.coreiot.io`, cổng `1883` theo hướng dẫn Core IoT. Cổng mặc định này truyền MQTT dạng plaintext. Có thể đặt `AGRI_MQTT_TLS=1` và chọn `AGRI_MQTT_PORT` nếu endpoint của thiết bị có TLS. [Kết nối thiết bị Core IoT](https://coreiot.io/docs/ket-noi-va-gui-du-lieu/) · [Xác thực ThingsBoard](https://thingsboard.io/docs/reference/mqtt-api/getting-connected/)

### Cấu hình bổ sung

| Tuỳ chọn | Mặc định và cách dùng |
|---|---|
| `AGRI_MQTT_ENABLED` | `1` khi dùng `deploy_web.sh`. Gán `0` nếu chỉ thử web local. `deploy.sh` bật MQTT khi truyền `AGRI_MQTT_ENABLED=1`. |
| `AGRI_MQTT_TOKEN` | Token do phiên terminal cấp. Khi biến này vắng, backend đọc file token cục bộ. |
| `AGRI_MQTT_TOKEN_FILE` | Đường dẫn thay thế nếu token do dịch vụ khác cấp. Mặc định là `agri-soybean-vla/.coreiot-token`. |
| `AGRI_MQTT_HOST`, `AGRI_MQTT_PORT`, `AGRI_MQTT_TLS` | Mặc định `app.coreiot.io`, `1883`, `0`. Khi bật TLS, port mặc định của client là `8883`; cần endpoint hỗ trợ cổng đó. |
| `NO_COLOR=1` | Tắt màu trong terminal. Khi redirect log ra file, backend tự dùng chữ thường không có mã màu. |

Trên máy khác có sẵn môi trường AgriVLA, cài Paho một lần và nhập token qua terminal ẩn ký tự nếu chưa có file token.

```bash
agri-soybean-vla/.venv-train/bin/python -m pip install --no-deps paho-mqtt==2.1.0
read -rsp 'Core IoT device access token: ' AGRI_MQTT_TOKEN
printf '\n'
export AGRI_MQTT_TOKEN
bash agri-soybean-vla/deploy_web.sh
```

## Dữ liệu xuất lên Core IoT

Topic `v1/devices/me/telemetry`, MQTT 3.1.1, QoS 1, `retain=false`. Ví dụ payload được ghi nhận trong smoke broker cục bộ, rút gọn ID cho dễ đọc.

```json
{
  "ts": 1796052233801,
  "values": {
    "action_vector": [3, 1, 3],
    "zone1": 3,
    "zone2": 1,
    "zone3": 3,
    "inference_id": "82d0c069b37d4a3394509a037f94007c"
  }
}
```

`ts` là Unix epoch milliseconds tại thời điểm backend xếp bản tin. `zone1`, `zone2`, `zone3` là ba số 0–3, có thể dùng trực tiếp làm data key cho widget. `action_vector` giữ nguyên thứ tự ba vùng trên web. `inference_id` cũng xuất hiện trong `X-Request-ID` của HTTP response và là `trace` trong log. Trường `request_id` trong JSON inference vẫn là tên lớp yêu cầu model đọc được, ví dụ `AUTO` hoặc `ZONE_ONLY/zone=1`. Mở thiết bị tương ứng trong Core IoT và xem **Latest telemetry** sau khi có `MQTT puback`. [ThingsBoard telemetry topic và timestamp](https://thingsboard.io/docs/reference/mqtt-api/telemetry/)

## Đọc log terminal

Mỗi dòng có timestamp đến mili giây theo `+07:00`, mức log, khối, loại sự kiện và các trường `key=value`. Trên TTY, `INFO` hiện xanh cyan, `WARNING` vàng và `ERROR` đỏ. Dùng `trace` để tìm mọi bước của cùng một lần bấm. `WEB`, tải model lúc khởi động, và sự kiện kết nối MQTT là log cấp tiến trình và có thể xen vào giữa các request.

| Log | Ý nghĩa |
|---|---|
| `WEB listening` | Server đã giữ cổng. `address` là địa chỉ mở trình duyệt. Model và MQTT có thể vẫn đang khởi động. |
| `MODEL loading`, `MODEL ready` | Hash bundle đã được kiểm khi load. `load_ms` là thời gian load, `960→5` là head ảnh đọc 5 cấp héo, `960→14` là head câu đọc 14 yêu cầu. `rgb` là kích thước ảnh sau tiền xử lý. `zone_valid` và `exact_valid` là kết quả VALID720 đã lưu của bundle. |
| `MQTT connecting`, `MQTT connected` | Client bắt đầu kết nối rồi broker chấp nhận phiên MQTT. `host`, `port`, `tls`, `topic`, `qos` mô tả transport. |
| `INPUT received` | Tiền tố tối đa 120 ký tự của lệnh và số ảnh. `image_kib` là dung lượng từng file ảnh nén trước khi giải mã, theo đúng thứ tự vùng. Token và base64 ảnh nằm ngoài các trường log. |
| `MODEL inferred` | `intent`, `params` đến từ head câu. `wilt` là ba cấp héo theo camera. `text_encoder_ms`, `vision_encoder_ms` đo hai lượt trích feature. `wait_ms` là thời gian chờ lượt CPU trước khi inference. `total_ms` gồm chuẩn bị ảnh, hai encoder, head và policy. |
| `ACTION predicted` | Vector cuối cùng theo thứ tự vùng. `0=OFF`, `1=LOW`, `2=MEDIUM`, `3=HIGH`. |
| `MQTT queued`, `MQTT queued_offline` | Bản tin được Paho giữ để gửi hoặc đang đợi mạng trở lại. `mid` là mã gói MQTT trong phiên. |
| `HTTP response status=200` | Backend đã trả kết quả cho web. MQTT ACK có thể đến sau. `400` là input không hợp lệ, `500` là lỗi xử lý. Request lỗi không tạo telemetry. |
| `MQTT puback` | Broker đã xác nhận bản tin QoS 1. `ms` đo từ khi xếp hàng đến khi có ACK và có thể gồm thời gian mất mạng. Đây là ACK nhận telemetry ở MQTT. |
| `MQTT disconnected`, `retry_pending`, `connect_refused` | Mất phiên, chưa tới được broker hoặc broker từ chối. Client thử lại tự động, backoff từ 1 giây và tối đa 30 giây, về 1 giây sau khi nối lại thành công. |
| `MQTT queue_full`, `publish_error`, `setup_failed` | Bản tin mới không vào hàng, lỗi publish hoặc lỗi khởi tạo publisher. Web vẫn có thể trả inference. Xem thêm trường `mqtt` ở `/api/status`. |
| `MQTT stopped`, `WEB stopped` | Tiến trình tắt. `pending` là số bản tin đang chờ ACK tại lúc tắt. |

Ví dụ một lượt đang online. Server thật ghi đầy đủ timestamp ở mỗi dòng và ID ở các dòng thuộc request.

```text
22:23:49.991 INFO    INPUT  received       trace=82d0… images=3 image_kib=[315.3,369.3,345.1]
22:23:53.801 INFO    MODEL  inferred       trace=82d0… intent=AUTO wilt=[4,2,4] total_ms=3809.9
22:23:53.801 INFO    ACTION predicted      trace=82d0… vector=[3,1,3]
22:23:53.802 INFO    MQTT   queued         trace=82d0… mid=1 vector=[3,1,3]
22:23:53.802 INFO    HTTP   response       trace=82d0… status=200
22:23:53.807 INFO    MQTT   puback         trace=82d0… mid=1 vector=[3,1,3] ms=5.2
```

Paho giữ tối đa 16 bản tin chưa ACK trong RAM, với một bản tin gửi chờ ACK tại một thời điểm. Khi tắt tiến trình, hàng đợi mất. QoS 1 có thể gửi lại một bản tin sau sự cố mạng. Dùng `inference_id` để đối chiếu bản gửi trùng ở Rule Chain nếu tích hợp thêm. Các log MQTT nên được đọc cùng timestamp `ts` gốc khi xử lý dữ liệu gửi muộn. [Cơ chế retry và QoS của Paho](https://eclipse.dev/paho/files/paho.mqtt.python/html/client.html)

## Đã kiểm

- Core IoT thực `app.coreiot.io:1883` trả CONNACK thành công cho credential thiết bị. Lượt xác thực chỉ mở và đóng kết nối.
- Broker cục bộ nhận đúng `[3,1,3]` của inference đầu tiên và trả PUBACK. Sau khi cưỡng bức ngắt kết nối, web vẫn trả HTTP 200 cùng vector `[3,0,3]`, publisher giữ bản tin, tự nối lại rồi nhận PUBACK. Cả hai vector khớp prediction của bundle đã lưu, và trace khớp `X-Request-ID`.
- Request lỗi trả HTTP 400 và không sinh telemetry. Thử luôn giới hạn 16 bản tin và che token khỏi log. Tám test web hiện có pass.
