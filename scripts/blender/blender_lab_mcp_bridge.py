"""Minimal FastMCP stdio bridge to Blender 5.1's official Lab MCP TCP server (localhost:9876)."""

import json
import os
import socket
from mcp.server.fastmcp import FastMCP

HOST = os.environ.get("BLENDER_MCP_HOST", "127.0.0.1")
PORT = int(os.environ.get("BLENDER_MCP_PORT", "9876"))

mcp = FastMCP("blender")


def send_to_blender(code: str) -> dict:
    payload = (json.dumps({"type": "execute", "code": code, "strict_json": False}) + "\0").encode("utf-8")
    with socket.create_connection((HOST, PORT), timeout=180) as sock:
        sock.sendall(payload)
        buf = bytearray()
        while True:
            chunk = sock.recv(65536)
            if not chunk:
                break
            buf.extend(chunk)
            if b"\0" in chunk:
                break
    raw = buf.split(b"\0", 1)[0].decode("utf-8", errors="replace")
    return json.loads(raw) if raw else {"status": "error", "message": "Empty response from Blender"}


@mcp.tool()
def execute_blender_code(code: str) -> str:
    """Execute Python (bpy/bmesh) code inside the running Blender 5.1 instance.
    Set `result = {...}` (a dict) in your code to return structured data.
    """
    resp = send_to_blender(code)
    return json.dumps(resp, ensure_ascii=False)


@mcp.tool()
def get_scene_summary() -> str:
    """Return all object names, types, locations, and bounding box sizes in the current Blender scene."""
    code = """
import bpy
items = []
for obj in bpy.data.objects:
    items.append({
        "name": obj.name,
        "type": obj.type,
        "parent": obj.parent.name if obj.parent else None,
        "location": [round(v, 3) for v in obj.location],
        "dimensions": [round(v, 3) for v in obj.dimensions],
    })
result = {"blender_version": bpy.app.version_string, "object_count": len(items), "objects": items}
"""
    return json.dumps(send_to_blender(code), ensure_ascii=False)


if __name__ == "__main__":
    mcp.run()
