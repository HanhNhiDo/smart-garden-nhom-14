"""Thiết bị giả lập: nói đúng giao thức MQTT của ESP32 để thử backend + web khi chưa cắm board.

Chạy:  python tools/sim_device.py --host localhost --arm
Gõ lệnh trong lúc chạy:  arm | disarm | empty | fill | dry 2 | wet 2 | broken 3 | fix 3 | quit
"""
import argparse
import asyncio
import json
import random
import sys
import time

import aiomqtt

for _s in (sys.stdout, sys.stderr):  # Windows: in tiếng Việt cả khi chuyển hướng ra file/pipe
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")


def ms() -> int:
    return int(time.time() * 1000)


class Sim:
    def __init__(self, args):
        self.a = args
        self.prefix = f"sg/{args.device}/"
        self.armed = False
        self.water_ok = True
        self.moisture = {1: 62.0, 2: 48.0, 3: 55.0}
        self.broken = set()
        self.cfg = {z: {"id": z, "threshold": 35, "mode": "manual", "pulseSeconds": 3, "soakSeconds": 60,
                        "maxPulses": 3} for z in (1, 2, 3)}
        self.running: int | None = None
        self.client: aiomqtt.Client | None = None
        self.auto_next: dict[int, float] = {1: 0, 2: 0, 3: 0}
        self.auto_pulses: dict[int, int] = {1: 0, 2: 0, 3: 0}
        self.cmd_task: asyncio.Task | None = None

    async def pub(self, sub, data, qos=1, retain=False):
        payload = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
        await self.client.publish(self.prefix + sub, payload, qos=qos, retain=retain)

    async def state(self):
        await self.pub("state", {"ts": ms(), "armed": self.armed, "waterOk": self.water_ok,
                                 "pumps": [{"id": z, "running": self.running == z} for z in (1, 2, 3)],
                                 "config": list(self.cfg.values()), "fw": "sim-1.0"}, retain=True)

    async def telemetry(self):
        zones = []
        for z in (1, 2, 3):
            if z in self.broken:
                zones.append({"id": z, "moisture": None, "raw": 4095})
            else:
                m = round(self.moisture[z])
                zones.append({"id": z, "moisture": m, "raw": int(3350 - m * 19)})
        t = 28 + random.uniform(-0.5, 0.5)
        await self.pub("telemetry", {"ts": ms(), "env": {"t": round(t, 1), "h": round(60 + random.uniform(-2, 2), 1),
                                                         "p": 1003.8, "lux": 300.0, "light": 62},
                                     "zones": zones, "water": {"raw": 800 if self.water_ok else 120,
                                                               "ok": self.water_ok}}, qos=0)

    async def event(self, zone, status, message):
        await self.pub("event", {"ts": ms(), "zoneId": zone, "status": status, "message": message})

    async def pulse(self, zone: int, seconds: int, cmd_id: str | None):
        self.running = zone
        await self.state()
        if cmd_id:
            await self.pub("cmd/ack", {"id": cmd_id, "status": "running"})
        t0 = time.time()
        end = t0 + seconds
        while time.time() < end:
            if self.running != zone or not self.water_ok or not self.armed:
                break
            await asyncio.sleep(0.1)
        stopped_early = self.running != zone or not self.water_ok or not self.armed
        if self.running == zone:
            self.running = None
        self.moisture[zone] = min(100, self.moisture[zone] + 6 * seconds)
        await self.state()
        if cmd_id:
            if stopped_early and (not self.water_ok or not self.armed):
                await self.pub("cmd/ack", {"id": cmd_id, "status": "failed",
                                           "message": "Bơm dừng giữa chừng vì bình cạn hoặc bị khóa."})
            else:
                await self.pub("cmd/ack", {"id": cmd_id, "status": "completed",
                                           "seconds": round(min(seconds, time.time() - t0), 1)})

    def reject_reason(self, zone):
        if not self.water_ok:
            return "Bình đã cạn nước."
        if not self.armed:
            return "Thiết bị chưa được ARM."
        if zone in self.broken:
            return "Cảm biến vùng này lỗi."
        if self.running is not None:
            return "Đang có bơm khác chạy."
        return None

    async def on_cmd(self, data):
        cid, zone, action = data.get("id"), data.get("zoneId"), data.get("action")
        if data.get("expiresAt") and data["expiresAt"] < ms():
            await self.pub("cmd/ack", {"id": cid, "status": "failed", "message": "Lệnh đã hết hạn."})
            return
        if action == "stop":
            if self.running == zone:
                self.running = None
            self.auto_next[zone] = time.time() + self.cfg[zone]["soakSeconds"]
            await self.pub("cmd/ack", {"id": cid, "status": "completed"})
            await self.state()
            return
        reason = self.reject_reason(zone)
        if reason:
            await self.pub("cmd/ack", {"id": cid, "status": "failed", "message": reason})
            return
        self.cmd_task = asyncio.create_task(self.pulse(zone, self.cfg[zone]["pulseSeconds"], cid))

    async def on_config(self, data):
        z = data.get("zoneId")
        if z not in (1, 2, 3):
            await self.pub("config/ack", {"reqId": data.get("reqId"), "ok": False, "message": "Vùng không hợp lệ."})
            return
        self.cfg[z] = {"id": z, **{k: data[k] for k in ("threshold", "mode", "pulseSeconds", "soakSeconds", "maxPulses")}}
        await asyncio.sleep(0.3)
        await self.pub("config/ack", {"reqId": data.get("reqId"), "ok": True, "config": self.cfg[z]})
        await self.state()

    async def auto_loop(self):
        while True:
            await asyncio.sleep(1)
            for z in (1, 2, 3):
                self.moisture[z] = max(5, self.moisture[z] - self.a.dry_rate)
            if self.running is not None or not self.armed or not self.water_ok:
                continue
            for z in (1, 2, 3):
                c = self.cfg[z]
                if c["mode"] != "auto" or z in self.broken or time.time() < self.auto_next[z]:
                    continue
                if self.moisture[z] >= c["threshold"]:
                    self.auto_pulses[z] = 0
                    continue
                if self.auto_pulses[z] >= c["maxPulses"]:
                    await self.event(z, "failed", f"Đã tưới tối đa {c['maxPulses']} lần nhưng đất vẫn khô. Tạm nghỉ 30 phút.")
                    self.auto_pulses[z] = 0
                    self.auto_next[z] = time.time() + 1800
                    continue
                self.auto_pulses[z] += 1
                await self.pulse(z, c["pulseSeconds"], None)
                await self.event(z, "success", f"Tự động tưới {c['pulseSeconds']} giây (lần {self.auto_pulses[z]}/{c['maxPulses']})")
                self.auto_next[z] = time.time() + c["soakSeconds"]
                break

    async def telemetry_loop(self):
        while True:
            await self.telemetry()
            await asyncio.sleep(self.a.interval)

    async def console(self):
        loop = asyncio.get_running_loop()
        while True:
            line = await loop.run_in_executor(None, sys.stdin.readline)
            if not line:
                await asyncio.sleep(3600)
                continue
            parts = line.split()
            if not parts:
                continue
            cmd, arg = parts[0], (int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None)
            if cmd == "arm" and self.water_ok:
                self.armed = True; await self.event(None, "info", "Đã mở khóa tưới (ARM)")
            elif cmd == "disarm":
                self.armed = False; self.running = None; await self.event(None, "info", "Đã khóa tưới")
            elif cmd == "empty":
                self.water_ok = False; self.armed = False; self.running = None
                await self.event(None, "failed", "Bình cạn nước: đã dừng bơm và khóa tưới")
            elif cmd == "fill":
                self.water_ok = True; await self.event(None, "info", "Bình đã đủ nước. Gạt công tắc ARM để mở khóa")
            elif cmd == "dry" and arg:
                self.moisture[arg] = 15
            elif cmd == "wet" and arg:
                self.moisture[arg] = 80
            elif cmd == "broken" and arg:
                self.broken.add(arg)
            elif cmd == "fix" and arg:
                self.broken.discard(arg)
            elif cmd == "quit":
                raise SystemExit
            await self.state(); await self.telemetry()
            print("ok", flush=True)

    async def run(self):
        will = aiomqtt.Will(self.prefix + "online", "0", qos=1, retain=True)
        async with aiomqtt.Client(self.a.host, self.a.port, identifier=f"{self.a.device}-sim", will=will) as client:
            self.client = client
            await client.subscribe(self.prefix + "cmd", qos=1)
            await client.subscribe(self.prefix + "config/set", qos=1)
            await self.pub("online", "1", retain=True)
            await self.event(None, "info", "Thiết bị khởi động: bơm tắt, chờ ARM")
            if self.a.arm:
                self.armed = True
                await self.event(None, "info", "Đã mở khóa tưới (ARM)")
            await self.state()
            tasks = [asyncio.create_task(self.telemetry_loop()), asyncio.create_task(self.auto_loop())]
            if not self.a.no_console:
                tasks.append(asyncio.create_task(self.console()))
            print(f"Thiết bị giả lập {self.a.device} đã kết nối {self.a.host}:{self.a.port}", flush=True)
            async for msg in client.messages:
                sub = msg.topic.value[len(self.prefix):]
                data = json.loads(msg.payload)
                if sub == "cmd":
                    await self.on_cmd(data)
                elif sub == "config/set":
                    await self.on_config(data)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--host", default="localhost")
    p.add_argument("--port", type=int, default=1883)
    p.add_argument("--device", default="SG-014")
    p.add_argument("--interval", type=float, default=10, help="chu kỳ gửi telemetry (giây)")
    p.add_argument("--dry-rate", type=float, default=0.05, help="độ ẩm giảm mỗi giây")
    p.add_argument("--arm", action="store_true", help="tự ARM khi khởi động")
    p.add_argument("--no-console", action="store_true")
    main = Sim(p.parse_args()).run()
    if sys.platform != "win32":
        asyncio.run(main)
    elif sys.version_info >= (3, 12):  # aiomqtt cần SelectorEventLoop, Windows mặc định dùng Proactor
        asyncio.run(main, loop_factory=asyncio.SelectorEventLoop)
    else:
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
        asyncio.run(main)
