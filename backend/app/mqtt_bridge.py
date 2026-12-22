"""Kết nối MQTT: nhận bản tin của thiết bị và gửi lệnh/cấu hình xuống."""
import asyncio
import json
import logging
import secrets
import ssl

import aiomqtt

from . import config, garden

# Không đặt tên "mqtt": aiomqtt dùng logger "mqtt" và tự hạ nó xuống WARNING, làm mất log INFO của bridge.
log = logging.getLogger("sg.mqtt")


class Bridge:
    # Chuẩn bị tiền tố topic và danh sách yêu cầu cấu hình đang chờ.
    def __init__(self) -> None:
        self.client: aiomqtt.Client | None = None
        self.prefix = f"sg/{config.DEVICE_ID}/"
        self._config_waiters: dict[str, asyncio.Future] = {}

    @property
    # Cho API biết cầu nối MQTT có thể gửi dữ liệu hay chưa.
    def connected(self) -> bool:
        return self.client is not None

    # Duy trì kết nối broker và chuyển bản tin thiết bị vào luồng xử lý vườn.
    async def run(self) -> None:
        while True:
            try:
                async with aiomqtt.Client(
                    hostname=config.MQTT_HOST, port=config.MQTT_PORT,
                    username=config.MQTT_USERNAME, password=config.MQTT_PASSWORD,
                    identifier=f"sg-backend-{secrets.token_hex(3)}", keepalive=30,
                    tls_context=ssl.create_default_context() if config.MQTT_TLS else None,
                ) as client:
                    self.client = client
                    await client.subscribe(self.prefix + "#", qos=1)
                    log.info("Đã kết nối MQTT %s:%s%s", config.MQTT_HOST, config.MQTT_PORT, " (TLS)" if config.MQTT_TLS else "")
                    async for msg in client.messages:
                        sub = msg.topic.value[len(self.prefix):]
                        try:
                            await garden.handle_message(sub, bytes(msg.payload or b""), retained=bool(msg.retain))
                        except Exception:  # một bản tin lỗi không được làm sập vòng nhận
                            log.exception("Lỗi xử lý bản tin %s", msg.topic.value)
            except aiomqtt.MqttError as e:
                log.warning("Mất kết nối MQTT (%s). Thử lại sau 3 giây.", e)
            finally:
                self.client = None
            await asyncio.sleep(3)

    # Gửi JSON lên topic của thiết bị đang quản lý.
    async def publish(self, sub: str, data: dict) -> None:
        if not self.client:
            raise ConnectionError("Máy chủ chưa kết nối được MQTT broker.")
        await self.client.publish(self.prefix + sub, json.dumps(data, ensure_ascii=False), qos=1, retain=False)

    # Gửi cấu hình và chờ ESP32 xác nhận theo mã yêu cầu.
    async def request_config(self, payload: dict, timeout: float) -> dict:
        """Gửi config/set và chờ config/ack có cùng reqId."""
        req_id = payload["reqId"]
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        self._config_waiters[req_id] = fut
        try:
            await self.publish("config/set", payload)
            return await asyncio.wait_for(fut, timeout)
        finally:
            self._config_waiters.pop(req_id, None)

    # Ghép phản hồi từ ESP32 với yêu cầu cấu hình đang chờ.
    def resolve_config(self, data: dict) -> None:
        fut = self._config_waiters.get(str(data.get("reqId") or ""))
        if fut and not fut.done():
            fut.set_result(data)


bridge = Bridge()
