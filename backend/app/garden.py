"""Xử lý bản tin từ thiết bị, cảnh báo, lệnh và dựng dữ liệu cho web."""
import json
import logging
import uuid
from datetime import UTC, datetime

from . import config, db

log = logging.getLogger("garden")
ZONE_IDS = (1, 2, 3)


# Dùng UTC làm mốc thời gian chung cho backend.
def now() -> datetime:
    return datetime.now(UTC)


# Đổi thời gian lưu trữ sang chuỗi cho web.
def iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


# Tạo mã định danh cho bản ghi mới.
def new_id() -> str:
    return uuid.uuid4().hex


# Chuẩn hóa số đo trước khi lưu hoặc trả về web.
def _num(value, digits=None):
    if value is None:
        return None
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    if f != f:  # NaN
        return None
    return round(f) if digits is None else round(f, digits)


# Đổi mốc thời gian của ESP32 sang thời gian backend sử dụng.
def _ts_from_device(ms) -> datetime:
    """Dùng thời gian thiết bị nếu hợp lý (đã đồng bộ NTP), nếu không dùng giờ máy chủ."""
    try:
        dt = datetime.fromtimestamp(int(ms) / 1000, UTC)
        if abs((dt - now()).total_seconds()) < 3600:
            return dt
    except (TypeError, ValueError, OverflowError, OSError):
        pass
    return now()


# Lưu sự kiện vào nhật ký hoạt động của vườn.
async def add_activity(zone_id: int | None, message: str, status: str, ts: datetime | None = None) -> None:
    await db.execute("INSERT INTO activities (id, ts, zone_id, message, status) VALUES (%s, %s, %s, %s, %s)",
                     (new_id(), ts or now(), zone_id, message, status))


# ---------------------------------------------------------------- device messages

# Cập nhật lần liên lạc gần nhất của thiết bị.
async def touch_device() -> None:
    await db.execute("UPDATE device SET last_seen = now(), online = true WHERE id = %s", (config.DEVICE_ID,))


# Phân loại bản tin MQTT và chuyển đến hàm xử lý tương ứng.
async def handle_message(subtopic: str, payload: bytes, retained: bool = False) -> None:
    """subtopic là phần sau `sg/<deviceId>/`.

    retained = bản tin cũ broker giữ lại và giao khi backend vừa kết nối (online, state). Nó không
    chứng tỏ thiết bị đang sống, nên không được làm mới last_seen hay trạng thái bơm.
    """
    if subtopic in ("cmd", "config/set"):
        return  # bản tin do chính backend gửi đi
    text = payload.decode("utf-8", errors="replace").strip()
    if subtopic == "online":
        if text == "1":
            if retained:
                return  # chờ telemetry/state mới để biết thiết bị còn sống
            await touch_device()
            await add_activity(None, "Thiết bị đã kết nối", "info")
        else:
            dev = await device_row()
            await db.execute("UPDATE device SET online = false WHERE id = %s", (config.DEVICE_ID,))
            await db.execute("UPDATE zones SET pump = 'idle'")
            if dev["online"]:
                await add_activity(None, "Thiết bị mất kết nối", "failed")
        await evaluate_alerts()
        return
    try:
        data = json.loads(text) if text else {}
    except json.JSONDecodeError:
        log.warning("Bỏ qua bản tin JSON lỗi trên %s: %r", subtopic, text[:200])
        return
    if not isinstance(data, dict):
        return
    if not retained:
        await touch_device()
    if subtopic == "telemetry":
        await on_telemetry(data)
    elif subtopic == "state":
        await on_state(data, retained)
    elif subtopic == "cmd/ack":
        await on_cmd_ack(data)
    elif subtopic == "config/ack":
        from .mqtt_bridge import bridge
        bridge.resolve_config(data)
    elif subtopic == "event":
        status = data.get("status") if data.get("status") in ("success", "failed", "info") else "info"
        zid = data.get("zoneId") if data.get("zoneId") in ZONE_IDS else None
        msg = str(data.get("message") or "")[:300]
        if msg:
            ts = _ts_from_device(data.get("ts"))
            if zid is not None and status == "success" and msg.startswith("Tự động tưới "):
                await db.execute(
                    "UPDATE zones SET last_watered = GREATEST(last_watered, %s) WHERE id = %s",
                    (ts, zid),
                )
            await add_activity(zid, msg, status, ts)
    await evaluate_alerts()


# Cập nhật số đo hiện tại và lưu lịch sử cảm biến.
async def on_telemetry(data: dict) -> None:
    ts = _ts_from_device(data.get("ts"))
    env = data.get("env") or {}
    t, h, light = _num(env.get("t"), 1), _num(env.get("h"), 1), _num(env.get("light"), 1)
    water = data.get("water") or {}
    await db.execute(
        "UPDATE device SET temperature=%s, humidity=%s, pressure=%s, lux=%s, light=%s, water_raw=COALESCE(%s, water_raw) "
        "WHERE id=%s",
        (t, h, _num(env.get("p"), 1), _num(env.get("lux"), 1), light, _num(water.get("raw")), config.DEVICE_ID))
    if isinstance(water.get("ok"), bool):
        await db.execute("UPDATE device SET water_ok=%s WHERE id=%s", (water["ok"], config.DEVICE_ID))
    for z in data.get("zones") or []:
        if not isinstance(z, dict) or z.get("id") not in ZONE_IDS:
            continue
        m = _num(z.get("moisture"))
        if m is not None:
            m = max(0, min(100, m))
        await db.execute("UPDATE zones SET moisture=%s, moisture_raw=%s WHERE id=%s", (m, _num(z.get("raw")), z["id"]))
        await db.execute(
            "INSERT INTO readings (ts, zone_id, moisture, temperature, humidity, light) VALUES (%s,%s,%s,%s,%s,%s) "
            "ON CONFLICT DO NOTHING", (ts, z["id"], m, t, h, light))


# Đồng bộ trạng thái bơm, công tắc AUTO và cấu hình từ ESP32.
async def on_state(data: dict, retained: bool = False) -> None:
    sets, params = [], []
    if isinstance(data.get("armed"), bool):
        sets.append("armed=%s"); params.append(data["armed"])
    if isinstance(data.get("waterOk"), bool):
        sets.append("water_ok=%s"); params.append(data["waterOk"])
    if data.get("fw"):
        sets.append("fw=%s"); params.append(str(data["fw"])[:40])
    if sets:
        await db.execute(f"UPDATE device SET {', '.join(sets)} WHERE id=%s", (*params, config.DEVICE_ID))
    # state cũ (retained) có thể ghi lúc bơm đang chạy rồi thiết bị mất điện: không tin trạng thái bơm trong đó.
    for p in ([] if retained else data.get("pumps") or []):
        if isinstance(p, dict) and p.get("id") in ZONE_IDS and isinstance(p.get("running"), bool):
            await db.execute("UPDATE zones SET pump=%s WHERE id=%s", ("running" if p["running"] else "idle", p["id"]))
    for c in data.get("config") or []:
        if isinstance(c, dict) and c.get("id") in ZONE_IDS and valid_watering(c):
            await db.execute(
                "UPDATE zones SET threshold=%s, mode=%s, pulse_seconds=%s, soak_seconds=%s, max_pulses=%s WHERE id=%s",
                (c["threshold"], c["mode"], c["pulseSeconds"], c["soakSeconds"], c["maxPulses"], c["id"]))


# Ghi tiến độ lệnh tưới theo phản hồi từ board.
async def on_cmd_ack(data: dict) -> None:
    cid, status = str(data.get("id") or ""), data.get("status")
    if status not in ("running", "completed", "failed"):
        return
    cmd = await db.fetchone("SELECT * FROM commands WHERE id=%s", (cid,))
    if not cmd or cmd["status"] in ("completed", "failed"):
        return
    message = str(data.get("message") or "")[:300] or None
    if status == "running":
        await db.execute("UPDATE commands SET status='running', started_at=now() WHERE id=%s", (cid,))
        await db.execute("UPDATE zones SET pump='running' WHERE id=%s", (cmd["zone_id"],))
        return
    if status == "completed":
        await db.execute("UPDATE commands SET status='completed', finished_at=now(), message=%s WHERE id=%s",
                         (message, cid))
        await db.execute("UPDATE zones SET pump='idle' WHERE id=%s", (cmd["zone_id"],))
        if cmd["action"] == "water":
            planned = cmd["seconds"] or 0
            actual = _num(data.get("seconds"), 1)
            actual = planned if actual is None else actual
            await db.execute("UPDATE zones SET last_watered=now() WHERE id=%s", (cmd["zone_id"],))
            text = f"Đã tưới trong {actual:g} giây" + (" (dừng sớm)" if actual < planned else "")
            await add_activity(cmd["zone_id"], text, "success")
        else:
            await add_activity(cmd["zone_id"], "Đã dừng tưới", "success")
        return
    reason = message or "Thiết bị không thực hiện được yêu cầu."
    await db.execute("UPDATE commands SET status='failed', finished_at=now(), message=%s WHERE id=%s", (reason, cid))
    if cmd["action"] == "water":
        await db.execute("UPDATE zones SET pump='idle' WHERE id=%s", (cmd["zone_id"],))
    label = "Không tưới được" if cmd["action"] == "water" else "Không dừng được"
    await add_activity(cmd["zone_id"], f"{label}: {reason}", "failed")


# ---------------------------------------------------------------- validation

# Kiểm tra thông số tưới nằm trong giới hạn firmware hỗ trợ.
def valid_watering(c: dict) -> bool:
    def is_int(v):
        return isinstance(v, int) and not isinstance(v, bool)
    return (is_int(c.get("threshold")) and 0 <= c["threshold"] <= 100
            and c.get("mode") in ("auto", "manual")
            and is_int(c.get("pulseSeconds")) and 1 <= c["pulseSeconds"] <= 3
            and is_int(c.get("soakSeconds")) and 60 <= c["soakSeconds"] <= 600
            and is_int(c.get("maxPulses")) and 1 <= c["maxPulses"] <= 3)


# ---------------------------------------------------------------- device status helpers

# Đọc bản ghi trạng thái thiết bị từ PostgreSQL.
async def device_row() -> dict:
    return await db.fetchone("SELECT * FROM device WHERE id=%s", (config.DEVICE_ID,))


# Dựa trên trạng thái kết nối và độ mới của bản tin để xác định online.
def is_online(dev: dict) -> bool:
    if not dev["online"] or dev["last_seen"] is None:
        return False
    return (now() - dev["last_seen"]).total_seconds() <= config.OFFLINE_AFTER_SECONDS


# ---------------------------------------------------------------- alerts

# Mở hoặc kết thúc cảnh báo theo tình trạng hiện tại của vườn.
async def evaluate_alerts() -> None:
    dev = await device_row()
    zones = await db.fetch("SELECT * FROM zones ORDER BY id")
    online = is_online(dev)
    conditions: dict[str, tuple[str, str, str]] = {}
    if not online:
        conditions["offline"] = ("critical", "Thiết bị mất kết nối",
                                 "Số liệu đang hiển thị là lần nhận cuối. Kiểm tra Wi-Fi và nguồn thiết bị.")
    else:
        if not dev["water_ok"]:
            conditions["empty"] = ("critical", "Bình chứa đã cạn nước",
                                   "Bơm bị chặn để tránh chạy khô. Thêm nước vào bình là tưới lại được.")
        # Công tắc AUTO tắt là trạng thái bình thường (chỉ tắt tự tưới), không phải cảnh báo.
        for z in zones:
            if z["moisture"] is None:
                if z["moisture_raw"] is not None:
                    conditions[f"sensor-{z['id']}"] = (
                        "warning", f"Cảm biến vùng {z['id']} không hợp lệ",
                        f"Kiểm tra dây và cảm biến trước khi tưới vùng {z['id']}.")
            elif z["moisture"] < z["threshold"]:
                extra = " Vùng đang ở chế độ thủ công." if z["mode"] == "manual" else ""
                conditions[f"dry-{z['id']}"] = (
                    "warning", f"Đất khô ở vùng {z['id']} · {z['name']}",
                    f"Độ ẩm đất {z['moisture']}/100, dưới ngưỡng tưới {z['threshold']}/100.{extra}")

    open_alerts = await db.fetch("SELECT * FROM alerts WHERE resolved_at IS NULL")
    for a in open_alerts:
        cond = a["condition"]
        if cond in conditions:
            sev, title, desc = conditions.pop(cond)
            if (sev, title, desc) != (a["severity"], a["title"], a["description"]):
                await db.execute("UPDATE alerts SET severity=%s, title=%s, description=%s WHERE id=%s",
                                 (sev, title, desc, a["id"]))
        elif online or cond == "offline":
            # Khi mất kết nối, giữ nguyên các cảnh báo khác vì chưa biết tình trạng thật.
            await db.execute("UPDATE alerts SET resolved_at=now() WHERE id=%s", (a["id"],))
    for cond, (sev, title, desc) in conditions.items():
        await db.execute(
            "INSERT INTO alerts (id, condition, severity, title, description) VALUES (%s,%s,%s,%s,%s) "
            "ON CONFLICT DO NOTHING", (new_id(), cond, sev, title, desc))


# ---------------------------------------------------------------- command timeouts

# Đánh dấu thất bại các lệnh quá hạn chờ thiết bị phản hồi.
async def expire_commands() -> None:
    rows = await db.fetch(
        "UPDATE commands SET status='failed', finished_at=now(), "
        "message='Thiết bị không phản hồi trước khi lệnh hết hạn.' "
        "WHERE status='pending' AND expires_at < now() - interval '2 seconds' RETURNING zone_id, action")
    for r in rows:
        await add_activity(r["zone_id"], "Lệnh " + ("tưới" if r["action"] == "water" else "dừng")
                           + " hết hạn vì thiết bị không phản hồi", "failed")
    rows = await db.fetch(
        "UPDATE commands SET status='failed', finished_at=now(), "
        "message='Không nhận được xác nhận bơm đã tắt. Kiểm tra thiết bị.' "
        "WHERE status='running' AND started_at < now() - make_interval(secs => COALESCE(seconds, 3) + 15) "
        "RETURNING zone_id")
    for r in rows:
        await add_activity(r["zone_id"], "Không nhận được xác nhận bơm đã tắt", "failed")


# ---------------------------------------------------------------- web payloads

# Định dạng dữ liệu một vùng tưới theo hợp đồng API.
def zone_json(z: dict) -> dict:
    return {
        "id": z["id"], "name": z["name"], "plant": z["plant"], "location": z["location"],
        "moisture": z["moisture"], "threshold": z["threshold"], "mode": z["mode"], "pump": z["pump"],
        "lastWatered": iso(z["last_watered"]), "pulseSeconds": z["pulse_seconds"],
        "soakSeconds": z["soak_seconds"], "maxPulses": z["max_pulses"],
    }


# Gộp thiết bị, vùng tưới, cảnh báo và nhật ký cho màn hình tổng quan.
async def garden_json() -> dict:
    dev = await device_row()
    zones = await db.fetch("SELECT * FROM zones ORDER BY id")
    alerts = await db.fetch(
        "SELECT * FROM alerts WHERE resolved_at IS NULL OR resolved_at > now() - interval '7 days' "
        "ORDER BY started_at DESC LIMIT 100")
    acts = await db.fetch("SELECT * FROM activities ORDER BY ts DESC LIMIT 100")
    return {
        "device": {
            "id": dev["id"], "online": is_online(dev), "armed": dev["armed"], "waterOk": dev["water_ok"],
            "lastSeen": iso(dev["last_seen"]) or "1970-01-01T00:00:00.000Z",
        },
        "environment": {
            "temperature": _num(dev["temperature"], 1), "humidity": _num(dev["humidity"]),
            "light": _num(dev["light"]),
        },
        "zones": [zone_json(z) for z in zones],
        "alerts": [{
            "id": a["id"], "condition": a["condition"], "severity": a["severity"], "title": a["title"],
            "description": a["description"], "timestamp": iso(a["started_at"]),
            "resolvedAt": iso(a["resolved_at"]), "acknowledged": a["acknowledged"],
        } for a in alerts],
        "activities": [{
            "id": a["id"], "timestamp": iso(a["ts"]), "zoneId": a["zone_id"], "message": a["message"],
            "status": a["status"],
        } for a in acts],
    }


# Gom số đo theo khoảng thời gian để giới hạn điểm trên biểu đồ.
async def readings_json(start: datetime, end: datetime, zone_id: int | None, limit: int) -> list[dict]:
    zones = 1 if zone_id else len(ZONE_IDS)
    # date_bin có thể chạm per_zone + 1 bucket (lệch hai đầu); trừ 1 để LIMIT không cắt mất bucket mới nhất.
    per_zone = max(1, limit // zones - 1)
    span = (end - start).total_seconds()
    bucket = max(60, -(-int(span) // per_zone))
    bucket = -(-bucket // 60) * 60  # làm tròn lên bội số của 1 phút
    sql = ("SELECT date_bin(make_interval(secs => %s), ts, TIMESTAMPTZ '2000-01-01') AS b, zone_id, "
           "avg(moisture) AS m, avg(temperature) AS t, avg(humidity) AS h, avg(light) AS l "
           "FROM readings WHERE ts >= %s AND ts <= %s")
    params: list = [bucket, start, end]
    if zone_id:
        sql += " AND zone_id = %s"
        params.append(zone_id)
    sql += " GROUP BY b, zone_id ORDER BY b, zone_id LIMIT %s"
    params.append(limit)
    rows = await db.fetch(sql, params)
    return [{
        "timestamp": iso(r["b"]), "zoneId": r["zone_id"], "moisture": _num(r["m"]),
        "temperature": _num(r["t"], 1), "humidity": _num(r["h"]), "light": _num(r["l"]),
    } for r in rows]


# Chuẩn hóa mốc thời gian truy vấn về UTC.
def parse_iso(value: str) -> datetime:
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)

