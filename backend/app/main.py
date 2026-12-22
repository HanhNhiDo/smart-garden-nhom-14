"""Smart Garden backend: REST API cho web + cầu nối MQTT tới ESP32.

Chạy:  uvicorn app.main:app --host 0.0.0.0 --port 3000
"""
import asyncio
import contextlib
import logging
from datetime import timedelta

from fastapi import APIRouter, Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import config, db, garden
from .garden import ZONE_IDS, iso, new_id, now, parse_iso
from .mqtt_bridge import bridge
from .security import new_token, token_hash, verify_password

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("api")
COOKIE = "sg_session"


class ApiError(Exception):
    # Lưu mã lỗi và thông báo để trả về qua API.
    def __init__(self, status: int, message: str):
        self.status, self.message = status, message


# Kiểm tra định kỳ lệnh hết hạn và cập nhật cảnh báo.
async def _background() -> None:
    while True:
        try:
            await garden.expire_commands()
            await garden.evaluate_alerts()
        except Exception:
            log.exception("Lỗi trong vòng kiểm tra nền")
        await asyncio.sleep(2)


@contextlib.asynccontextmanager
# Khởi tạo PostgreSQL và tác vụ MQTT khi API chạy, rồi dọn tài nguyên khi dừng.
async def lifespan(_app: FastAPI):
    await db.init_db()
    tasks = [asyncio.create_task(bridge.run()), asyncio.create_task(_background())]
    try:
        yield
    finally:
        for t in tasks:
            t.cancel()
        await db.close_db()


app = FastAPI(title="Smart Garden API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=config.ALLOWED_ORIGINS, allow_credentials=True,
                   allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type"])


@app.middleware("http")
async def check_origin(request: Request, call_next):
    """Chặn CSRF: request ghi từ trình duyệt phải đến từ origin frontend đã khai báo."""
    if request.method in ("POST", "PUT", "DELETE"):
        origin = request.headers.get("origin")
        if origin and origin.rstrip("/") not in config.ALLOWED_ORIGINS:
            return JSONResponse({"message": "Nguồn yêu cầu không được phép."}, status_code=403)
    return await call_next(request)


@app.exception_handler(ApiError)
# Trả lỗi nghiệp vụ theo định dạng JSON của API.
async def _api_error(_req: Request, exc: ApiError):
    return JSONResponse({"message": exc.message}, status_code=exc.status)


@app.exception_handler(RequestValidationError)
# Báo dữ liệu đầu vào không hợp lệ cho giao diện.
async def _validation_error(_req: Request, _exc: RequestValidationError):
    return JSONResponse({"message": "Dữ liệu gửi lên không hợp lệ."}, status_code=400)


@app.exception_handler(StarletteHTTPException)
# Chuyển lỗi HTTP thành thông báo JSON thống nhất.
async def _http_error(_req: Request, exc: StarletteHTTPException):
    msg = {404: "Không tìm thấy.", 405: "Phương thức không được hỗ trợ."}.get(exc.status_code, str(exc.detail))
    return JSONResponse({"message": msg}, status_code=exc.status_code)


api = APIRouter(prefix="/api")


# Đọc nội dung JSON và yêu cầu dữ liệu dạng đối tượng.
async def _json(request: Request) -> dict:
    try:
        data = await request.json()
    except Exception:
        raise ApiError(400, "Dữ liệu gửi lên không hợp lệ.")
    if not isinstance(data, dict):
        raise ApiError(400, "Dữ liệu gửi lên không hợp lệ.")
    return data


# ---------------------------------------------------------------- session

# Xác thực cookie phiên trước khi cho truy cập dữ liệu vườn.
async def require_session(request: Request) -> int:
    token = request.cookies.get(COOKIE)
    if token:
        row = await db.fetchone("SELECT user_id FROM sessions WHERE token_hash=%s AND expires_at > now()",
                                (token_hash(token),))
        if row:
            return row["user_id"]
    raise ApiError(401, "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")


# Gắn cookie phiên với thiết lập phù hợp môi trường chạy.
def _set_cookie(response: Response, token: str, max_age: int) -> None:
    response.set_cookie(COOKIE, token, max_age=max_age, httponly=True, path="/",
                        secure=config.COOKIE_SECURE, samesite="none" if config.COOKIE_CROSS_SITE else "lax")


@api.post("/session", status_code=204)
# Kiểm tra tài khoản PostgreSQL và cấp phiên cho API thiết bị.
async def login(request: Request, response: Response):
    data = await _json(request)
    username, password = str(data.get("username") or "").strip(), str(data.get("password") or "")
    user = await db.fetchone("SELECT id, password_hash FROM users WHERE username=%s", (username,))
    if not user or not verify_password(password, user["password_hash"]):
        await asyncio.sleep(0.5)
        raise ApiError(401, "Sai tên đăng nhập hoặc mật khẩu.")
    token = new_token()
    await db.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (%s, %s, %s)",
                     (token_hash(token), user["id"], now() + timedelta(days=config.SESSION_DAYS)))
    _set_cookie(response, token, config.SESSION_DAYS * 86400)


@api.get("/session", status_code=204)
# Cho giao diện biết phiên hiện tại còn hiệu lực.
async def session_status(_user: int = Depends(require_session)):
    return None


@api.delete("/session", status_code=204)
# Thu hồi phiên trong PostgreSQL và xóa cookie phía trình duyệt.
async def logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE)
    if token:
        await db.execute("DELETE FROM sessions WHERE token_hash=%s", (token_hash(token),))
    response.delete_cookie(COOKIE, path="/", secure=config.COOKIE_SECURE,
                           samesite="none" if config.COOKIE_CROSS_SITE else "lax")


# ---------------------------------------------------------------- garden & readings

@api.get("/garden")
# Trả ảnh chụp trạng thái vườn cho màn hình tổng quan.
async def get_garden(_user: int = Depends(require_session)):
    return await garden.garden_json()


@api.get("/readings")
# Kiểm tra bộ lọc và trả lịch sử cảm biến cho biểu đồ.
async def get_readings(request: Request, _user: int = Depends(require_session)):
    q = request.query_params
    try:
        start, end = parse_iso(q["from"]), parse_iso(q["to"])
        zone_id = int(q["zoneId"]) if q.get("zoneId") else None
        limit = int(q.get("limit") or 360)
    except (KeyError, ValueError):
        raise ApiError(400, "Khoảng thời gian không hợp lệ.")
    if start >= end or (end - start) > timedelta(days=31, minutes=5):
        raise ApiError(400, "Chọn khoảng thời gian tối đa 31 ngày.")
    if zone_id is not None and zone_id not in ZONE_IDS:
        raise ApiError(400, "Vùng không hợp lệ.")
    limit = max(3, min(limit, 1000))
    return await garden.readings_json(start, end, zone_id, limit)


# ---------------------------------------------------------------- commands

# Chuẩn hóa trạng thái lệnh trước khi trả về web.
def _command_json(c: dict) -> dict:
    out = {"id": c["id"], "zoneId": c["zone_id"], "action": c["action"], "status": c["status"]}
    if c.get("message"):
        out["message"] = c["message"]
    return out


@api.post("/commands", status_code=202)
# Kiểm tra điều kiện tưới, lưu lệnh chờ và gửi lệnh tới ESP32 qua MQTT.
async def post_command(request: Request, response: Response, _user: int = Depends(require_session)):
    data = await _json(request)
    zone_id, action = data.get("zoneId"), data.get("action")
    request_id = str(data.get("requestId") or "").strip()
    if zone_id not in ZONE_IDS or action not in ("water", "stop") or not (1 <= len(request_id) <= 100):
        raise ApiError(400, "Yêu cầu không hợp lệ.")
    try:
        expires_at = parse_iso(str(data.get("expiresAt")))
    except ValueError:
        raise ApiError(400, "Thời hạn lệnh không hợp lệ.")

    existing = await db.fetchone("SELECT * FROM commands WHERE request_id=%s", (request_id,))
    if existing:  # gửi trùng -> trả lại lệnh cũ
        response.status_code = 200
        return _command_json(existing)
    if expires_at <= now():
        raise ApiError(409, "Yêu cầu đã hết hạn. Vui lòng thử lại.")
    expires_at = min(expires_at, now() + timedelta(seconds=30))

    dev = await garden.device_row()
    if not garden.is_online(dev) or not bridge.connected:
        raise ApiError(503, "Thiết bị đang mất kết nối. Chưa thể gửi lệnh.")
    zone = await db.fetchone("SELECT * FROM zones WHERE id=%s", (zone_id,))
    if action == "water":
        if not dev["water_ok"]:
            raise ApiError(409, "Bình đã cạn nước. Thêm nước vào bình rồi thử lại.")
        # Công tắc AUTO (dev["armed"]) chỉ bật/tắt tự tưới, không chặn tưới tay.
        if zone["moisture"] is None:
            raise ApiError(409, "Cảm biến vùng này chưa có dữ liệu hợp lệ.")
        if await db.fetchone("SELECT 1 FROM zones WHERE pump='running'"):
            raise ApiError(409, "Đang tưới vùng khác. Chờ tưới xong hoặc dừng trước khi tưới vùng này.")
        if await db.fetchone("SELECT 1 FROM commands WHERE action='water' AND status IN ('pending','running')"):
            raise ApiError(409, "Đang có một lệnh tưới chờ xử lý.")

    cmd_id = new_id()
    seconds = zone["pulse_seconds"] if action == "water" else None
    await db.execute(
        "INSERT INTO commands (id, request_id, zone_id, action, status, expires_at, seconds) "
        "VALUES (%s,%s,%s,%s,'pending',%s,%s)", (cmd_id, request_id, zone_id, action, expires_at, seconds))
    try:
        await bridge.publish("cmd", {"id": cmd_id, "zoneId": zone_id, "action": action,
                                     "expiresAt": int(expires_at.timestamp() * 1000)})
    except Exception:
        await db.execute("UPDATE commands SET status='failed', message='Không gửi được lệnh tới thiết bị.' "
                         "WHERE id=%s", (cmd_id,))
        raise ApiError(503, "Không gửi được lệnh tới thiết bị. Kiểm tra MQTT broker.")
    return {"id": cmd_id, "zoneId": zone_id, "action": action, "status": "pending"}


@api.get("/commands/{cmd_id}")
# Cho web theo dõi kết quả xử lý lệnh tưới.
async def get_command(cmd_id: str, _user: int = Depends(require_session)):
    c = await db.fetchone("SELECT * FROM commands WHERE id=%s", (cmd_id,))
    if not c:
        raise ApiError(404, "Không tìm thấy lệnh.")
    return _command_json(c)


# ---------------------------------------------------------------- zone config

WATERING_KEYS = ("threshold", "mode", "pulseSeconds", "soakSeconds", "maxPulses")


@api.put("/zones/{zone_id}/config", status_code=204)
# Đồng bộ cấu hình tưới với ESP32 trước khi lưu thay đổi.
async def put_zone_config(zone_id: int, request: Request, _user: int = Depends(require_session)):
    if zone_id not in ZONE_IDS:
        raise ApiError(404, "Không tìm thấy vùng tưới.")
    data = await _json(request)
    name = str(data.get("name") or "").strip()
    plant = str(data.get("plant") or "").strip()
    location = str(data.get("location") if data.get("location") is not None else "").strip()
    if not (1 <= len(name) <= 40) or not (1 <= len(plant) <= 40) or len(location) > 40 \
            or not garden.valid_watering(data):
        raise ApiError(400, "Cấu hình không hợp lệ. Kiểm tra lại các giới hạn.")

    zone = await db.fetchone("SELECT * FROM zones WHERE id=%s", (zone_id,))
    current = {"threshold": zone["threshold"], "mode": zone["mode"], "pulseSeconds": zone["pulse_seconds"],
               "soakSeconds": zone["soak_seconds"], "maxPulses": zone["max_pulses"]}
    wanted = {k: data[k] for k in WATERING_KEYS}

    if wanted != current:
        dev = await garden.device_row()
        if not garden.is_online(dev) or not bridge.connected:
            raise ApiError(503, "Thiết bị mất kết nối. Chưa thể đồng bộ cấu hình.")
        if await db.fetchone("SELECT 1 FROM zones WHERE pump='running'") or \
                await db.fetchone("SELECT 1 FROM commands WHERE status IN ('pending','running')"):
            raise ApiError(409, "Chờ lệnh tưới hoàn tất trước khi đổi cấu hình.")
        try:
            ack = await bridge.request_config({"reqId": new_id(), "zoneId": zone_id, **wanted},
                                              config.CONFIG_ACK_TIMEOUT)
        except asyncio.TimeoutError:
            raise ApiError(503, "Thiết bị chưa xác nhận cấu hình. Kiểm tra kết nối rồi thử lại.")
        except ConnectionError:
            raise ApiError(503, "Máy chủ chưa kết nối được MQTT broker.")
        if not ack.get("ok"):
            raise ApiError(409, str(ack.get("message") or "Thiết bị từ chối cấu hình này."))
        applied = ack.get("config") if isinstance(ack.get("config"), dict) else {}
        if not garden.valid_watering(applied):
            applied = wanted
        await db.execute(
            "UPDATE zones SET threshold=%s, mode=%s, pulse_seconds=%s, soak_seconds=%s, max_pulses=%s WHERE id=%s",
            (applied["threshold"], applied["mode"], applied["pulseSeconds"], applied["soakSeconds"],
             applied["maxPulses"], zone_id))

    await db.execute("UPDATE zones SET name=%s, plant=%s, location=%s WHERE id=%s", (name, plant, location, zone_id))
    await garden.add_activity(zone_id, "Đã cập nhật cài đặt tưới", "info")
    await garden.evaluate_alerts()


# ---------------------------------------------------------------- alerts

@api.post("/alerts/{alert_id}/acknowledge", status_code=204)
# Ghi nhận người dùng đã đọc cảnh báo.
async def ack_alert(alert_id: str, _user: int = Depends(require_session)):
    if not await db.execute("UPDATE alerts SET acknowledged=true WHERE id=%s", (alert_id,)):
        raise ApiError(404, "Không tìm thấy cảnh báo.")


@api.get("/health")
# Báo trạng thái API, kết nối MQTT và lần gần nhất thấy thiết bị.
async def health():
    dev = await garden.device_row()
    return {"ok": True, "mqtt": bridge.connected, "deviceOnline": garden.is_online(dev),
            "lastSeen": iso(dev["last_seen"])}


app.include_router(api)
