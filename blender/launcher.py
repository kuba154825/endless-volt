"""Headless Blender MCP server.

    blender --background --python blender/launcher.py

The stock add-on refuses to start in background mode because it executes
commands from a bpy.app.timers callback, and timers never fire under
`--background`.  Blender also exits as soon as its --python script returns.
This launcher reuses the add-on's own server class, but
  * opens the socket itself (skipping the background-mode guard), and
  * keeps the main thread alive, draining the command queue on that thread.
bpy is therefore only ever touched from the main thread, exactly as in the GUI.
"""
import importlib
import os
import socket
import sys
import threading
import time

import bpy

HOST, PORT = "127.0.0.1", int(os.environ.get("BLENDER_MCP_PORT", "9876"))


def load_addon():
    for name in ("blender_mcp", "bl_ext.user_default.blender_mcp"):
        try:
            bpy.ops.preferences.addon_enable(module=name)
            return importlib.import_module(name)
        except Exception as exc:  # try the next known module name
            print("add-on candidate failed:", name, exc)
    sys.exit("Blender MCP add-on not found")


addon = load_addon()


class HeadlessServer(addon.BlenderMCPServer):
    def start(self):
        self.running = True
        self.socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.socket.bind((self.host, self.port))
        self.socket.listen(5)
        self.server_thread = threading.Thread(target=self._server_loop, daemon=True)
        self.server_thread.start()
        print(f"HEADLESS_MCP_READY {self.host}:{self.port}", flush=True)

    def serve_forever(self):
        while self.running:
            self._drain_command_queue()  # executes on the main thread
            time.sleep(0.02)


server = HeadlessServer(host=HOST, port=PORT)
bpy.types.blendermcp_server = server
server.start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    server.stop()
