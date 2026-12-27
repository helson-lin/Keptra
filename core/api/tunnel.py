"""Built-in tunnel (Cloudflare Tunnel / FRP) management endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Body, HTTPException

from core import tunnel
from core.schemas import TunnelInstallRequest

router = APIRouter(tags=["tunnel"])


@router.get("/api/tunnel/status")
def tunnel_status():
    return tunnel.manager.status()


@router.post("/api/tunnel/config")
def tunnel_save_config(payload: dict = Body(...)):
    tunnel.save_tunnel_config(payload)
    return tunnel.manager.status()


@router.post("/api/tunnel/start")
def tunnel_start(payload: dict = Body(default=None)):
    try:
        return tunnel.manager.start(payload if isinstance(payload, dict) and payload else None)
    except FileNotFoundError as exc:
        raise HTTPException(400, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(500, str(exc)) from exc


@router.post("/api/tunnel/stop")
def tunnel_stop():
    return tunnel.manager.stop()


@router.post("/api/tunnel/install")
def tunnel_install(payload: TunnelInstallRequest):
    provider = payload.provider.strip()
    try:
        return tunnel.manager.install(provider)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"下载安装 {provider} 失败: {exc}") from exc
