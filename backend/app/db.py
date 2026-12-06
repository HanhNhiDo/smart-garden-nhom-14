"""Kết nối PostgreSQL, tạo bảng và dữ liệu ban đầu."""
from pathlib import Path

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from . import config
from .security import hash_password

pool = AsyncConnectionPool(config.DATABASE_URL, min_size=1, max_size=10, open=False,
                           kwargs={"row_factory": dict_row, "autocommit": True})

DEFAULT_ZONES = [
    (1, "Vùng 1", "Húng quế", "Bệ cửa sổ"),
    (2, "Vùng 2", "Trầu bà", "Phòng khách"),
    (3, "Vùng 3", "Lưỡi hổ", "Ban công"),
]


async def init_db() -> None:
    await pool.open(wait=True)
    schema = (Path(__file__).parent / "schema.sql").read_text(encoding="utf-8")
    async with pool.connection() as conn:
        await conn.execute(schema)
        await conn.execute("INSERT INTO device (id) VALUES (%s) ON CONFLICT DO NOTHING", (config.DEVICE_ID,))
        for zid, name, plant, location in DEFAULT_ZONES:
            await conn.execute(
                "INSERT INTO zones (id, name, plant, location) VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING",
                (zid, name, plant, location))
        row = await (await conn.execute("SELECT 1 FROM users WHERE username = %s", (config.ADMIN_USERNAME,))).fetchone()
        if not row:
            await conn.execute("INSERT INTO users (username, password_hash) VALUES (%s, %s)",
                               (config.ADMIN_USERNAME, hash_password(config.ADMIN_PASSWORD)))
        await conn.execute("DELETE FROM sessions WHERE expires_at < now()")


async def close_db() -> None:
    await pool.close()


async def fetch(sql: str, params=None) -> list[dict]:
    async with pool.connection() as conn:
        return await (await conn.execute(sql, params)).fetchall()


async def fetchone(sql: str, params=None) -> dict | None:
    async with pool.connection() as conn:
        return await (await conn.execute(sql, params)).fetchone()


async def execute(sql: str, params=None) -> int:
    async with pool.connection() as conn:
        cur = await conn.execute(sql, params)
        return cur.rowcount
