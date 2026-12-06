"""Kiểm tra nhanh backend theo hợp đồng API (cần backend + broker + sim_device.py đang chạy).

Chạy:  python tools/e2e_check.py --base http://localhost:3000/api
"""
import argparse
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone

UTC = timezone.utc  # datetime.UTC chỉ có từ Python 3.11

import httpx

for _s in (sys.stdout, sys.stderr):  # Windows: in tiếng Việt cả khi chuyển hướng ra file/pipe
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

p = argparse.ArgumentParser()
p.add_argument("--base", default="http://localhost:3000/api")
p.add_argument("--user", default="nhom14")
p.add_argument("--password", default="vuon14")
a = p.parse_args()

c = httpx.Client(base_url=a.base, timeout=10, headers={"Content-Type": "application/json"})
ok = 0


def check(cond, label):
    global ok
    print(("PASS " if cond else "FAIL ") + label)
    if not cond:
        raise SystemExit(1)
    ok += 1


def iso(dt):
    return dt.isoformat().replace("+00:00", "Z")


def command(zone, action):
    r = c.post("/commands", json={"zoneId": zone, "action": action, "requestId": uuid.uuid4().hex,
                                  "expiresAt": iso(datetime.now(UTC) + timedelta(seconds=5))})
    return r


def wait_cmd(cid, until=("completed", "failed"), timeout=15):
    t0 = time.time()
    seen = []
    while time.time() - t0 < timeout:
        s = c.get(f"/commands/{cid}").json()
        if not seen or seen[-1] != s["status"]:
            seen.append(s["status"])
        if s["status"] in until:
            return s, seen
        time.sleep(0.3)
    return s, seen


check(c.get("/garden").status_code == 401, "GET /garden không có phiên -> 401")
check(c.post("/session", json={"username": a.user, "password": "sai"}).status_code == 401, "Sai mật khẩu -> 401")
check(c.post("/session", json={"username": a.user, "password": a.password}).status_code in (200, 204), "Đăng nhập")
check(c.get("/session").status_code in (200, 204), "GET /session còn phiên")

g = c.get("/garden").json()
check(g["device"]["online"], "Thiết bị online")
check(len(g["zones"]) == 3, "Đủ 3 vùng")

# Tưới tay vùng 1
r = command(1, "water")
check(r.status_code == 202 and r.json()["status"] == "pending", "POST /commands water -> 202 pending")
s, seen = wait_cmd(r.json()["id"])
check(s["status"] == "completed" and "running" in seen, f"Lệnh tưới đi qua running -> completed ({seen})")
g = c.get("/garden").json()
check(g["zones"][0]["lastWatered"] is not None, "lastWatered của vùng 1 được cập nhật")

# Chống gửi trùng
rid = uuid.uuid4().hex
body = {"zoneId": 2, "action": "stop", "requestId": rid, "expiresAt": iso(datetime.now(UTC) + timedelta(seconds=5))}
r1, r2 = c.post("/commands", json=body), c.post("/commands", json=body)
check(r1.json()["id"] == r2.json()["id"], "Cùng requestId trả cùng một lệnh")

# Hết hạn
r = c.post("/commands", json={"zoneId": 1, "action": "water", "requestId": uuid.uuid4().hex,
                              "expiresAt": iso(datetime.now(UTC) - timedelta(seconds=1))})
check(r.status_code == 409, "Lệnh đã hết hạn -> 409")

# Một bơm tại một thời điểm + dừng
r = command(3, "water")
s, _ = wait_cmd(r.json()["id"], until=("running", "completed", "failed"))
r2 = command(2, "water")
check(r2.status_code == 409, "Đang tưới vùng 3 thì từ chối tưới vùng 2 -> 409")
rs = command(3, "stop")
check(rs.status_code == 202, "Dừng vẫn được chấp nhận khi đang tưới")
s, _ = wait_cmd(rs.json()["id"])
check(s["status"] == "completed", "Lệnh dừng completed")

# Cấu hình
cfg = {"name": "Góc xanh", "plant": "Trầu bà", "location": "Phòng khách", "threshold": 40, "mode": "auto",
       "pulseSeconds": 2, "soakSeconds": 120, "maxPulses": 2}
time.sleep(1.5)
r = c.put("/zones/2/config", json=cfg)
check(r.status_code in (200, 204), f"PUT config được thiết bị xác nhận ({r.status_code} {r.text})")
z2 = c.get("/garden").json()["zones"][1]
check(z2["threshold"] == 40 and z2["mode"] == "auto" and z2["name"] == "Góc xanh", "GET /garden trả cấu hình mới")
z1 = c.get("/garden").json()["zones"][0]
check(z1["threshold"] == 35, "Vùng 1 giữ cấu hình cũ")
bad = dict(cfg, pulseSeconds=9)
check(c.put("/zones/2/config", json=bad).status_code == 400, "Cấu hình sai giới hạn -> 400")

# Lịch sử
now = datetime.now(UTC)
rows = c.get("/readings", params={"from": iso(now - timedelta(hours=1)), "to": iso(now), "limit": 360}).json()
check(len(rows) > 0 and {"timestamp", "zoneId", "moisture", "temperature", "humidity", "light"} <= set(rows[0]),
      f"GET /readings trả {len(rows)} điểm đúng trường")
check(c.get("/readings", params={"from": iso(now - timedelta(days=40)), "to": iso(now)}).status_code == 400,
      "Khoảng > 31 ngày -> 400")

# Cảnh báo
alerts = c.get("/garden").json()["alerts"]
if alerts:
    check(c.post(f"/alerts/{alerts[0]['id']}/acknowledge").status_code == 204, "Đánh dấu đã đọc cảnh báo")

# CSRF
r = c.post("/commands", json={}, headers={"Origin": "https://evil.example"})
check(r.status_code == 403, "Origin lạ -> 403")

check(c.delete("/session").status_code == 204, "Đăng xuất")
check(c.get("/garden").status_code == 401, "Sau đăng xuất -> 401")
print(f"\nTất cả {ok} bước đều đạt.")
