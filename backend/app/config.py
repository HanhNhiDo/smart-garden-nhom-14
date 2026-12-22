"""Cấu hình đọc từ biến môi trường (hoặc file .env cạnh thư mục backend)."""
import os
from pathlib import Path


def _load_dotenv() -> None:
    env = Path(__file__).resolve().parent.parent / ".env"
    if not env.exists():
        return
    for line in env.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://smartgarden:smartgarden@localhost:5432/smartgarden")

MQTT_HOST = os.getenv("MQTT_HOST", "localhost")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_USERNAME = os.getenv("MQTT_USERNAME") or None
MQTT_PASSWORD = os.getenv("MQTT_PASSWORD") or None
# true khi dùng broker trên cloud (HiveMQ Cloud...) qua TLS, thường cổng 8883
MQTT_TLS = _bool("MQTT_TLS", False)

DEVICE_ID = os.getenv("DEVICE_ID", "SG-014")

# Tài khoản web được tạo khi khởi động nếu chưa có.
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "nhom14")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "vuon14")

# Các origin frontend được phép gọi API (phân tách bằng dấu phẩy).
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in os.getenv(
    "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:5174").split(",") if o.strip()]

# Khi frontend và backend khác site (ví dụ Vercel + backend HTTPS riêng): COOKIE_CROSS_SITE=true
# -> cookie SameSite=None; Secure (bắt buộc backend chạy HTTPS).
COOKIE_CROSS_SITE = _bool("COOKIE_CROSS_SITE", False)
COOKIE_SECURE = _bool("COOKIE_SECURE", COOKIE_CROSS_SITE)
SESSION_DAYS = int(os.getenv("SESSION_DAYS", "7"))

# Sau bao lâu không nhận được gì từ thiết bị thì coi là mất kết nối.
OFFLINE_AFTER_SECONDS = int(os.getenv("OFFLINE_AFTER_SECONDS", "600"))
# Thời gian chờ thiết bị xác nhận cấu hình.
CONFIG_ACK_TIMEOUT = float(os.getenv("CONFIG_ACK_TIMEOUT", "6"))
