"""Local FastAPI bridge for the official TrackNetV3 inference pipeline.

The browser sends a video file to localhost. The official TrackNetV3 repository
and its checkpoints must be installed beside this file before analysis works.
"""
from __future__ import annotations

import asyncio
import csv
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

import cv2
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

BASE_DIR = Path(__file__).resolve().parent
TRACKNET_DIR = BASE_DIR / "TrackNetV3"
CHECKPOINT_DIR = TRACKNET_DIR / "ckpts"
TRACKNET_CHECKPOINT = CHECKPOINT_DIR / "TrackNet_best.pt"
INPAINT_CHECKPOINT = CHECKPOINT_DIR / "InpaintNet_best.pt"
MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024  # 2 GiB safety cap

app = FastAPI(title="RallyVision TrackNetV3 Local API", version="0.4.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


def model_status() -> Dict[str, Any]:
    repo_ok = (TRACKNET_DIR / "predict.py").is_file()
    tracknet_ok = TRACKNET_CHECKPOINT.is_file()
    inpaint_ok = INPAINT_CHECKPOINT.is_file()
    ready = repo_ok and tracknet_ok and inpaint_ok
    if not repo_ok:
        message = "Chưa có thư mục TrackNetV3. Hãy chạy setup_tracknet_windows.bat."
    elif not tracknet_ok or not inpaint_ok:
        missing = []
        if not tracknet_ok:
            missing.append("TrackNet_best.pt")
        if not inpaint_ok:
            missing.append("InpaintNet_best.pt")
        message = "Thiếu checkpoint: " + ", ".join(missing)
    else:
        message = "TrackNetV3 và InpaintNet sẵn sàng"
    return {
        "ready": ready,
        "message": message,
        "tracknet_checkpoint": tracknet_ok,
        "inpaint_checkpoint": inpaint_ok,
        "device_hint": "CUDA nếu PyTorch nhận GPU NVIDIA, nếu không sẽ dùng CPU",
    }


@app.get("/health")
def health() -> Dict[str, Any]:
    return model_status()


def _read_video_meta(path: Path) -> Tuple[float, int, int, int]:
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise ValueError("OpenCV không mở được video. Hãy thử MP4 mã hóa H.264.")
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
    frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    cap.release()
    if fps <= 0:
        fps = 30.0
    return fps, frames, width, height


def _run_inference(video_path: Path, output_dir: Path) -> Dict[str, Any]:
    predictor = TRACKNET_DIR / "predict.py"
    command = [
        sys.executable,
        str(predictor),
        "--video_file", video_path.as_posix(),
        "--tracknet_file", TRACKNET_CHECKPOINT.as_posix(),
        "--inpaintnet_file", INPAINT_CHECKPOINT.as_posix(),
        "--save_dir", output_dir.as_posix(),
        "--eval_mode", "weight",
    ]

    fps, frame_count, width, height = _read_video_meta(video_path)
    # Use the iterable dataset for long clips to avoid loading every frame into RAM.
    if frame_count > 2400:
        command.append("--large_video")

    started = time.perf_counter()
    try:
        completed = subprocess.run(
            command,
            cwd=str(TRACKNET_DIR),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=60 * 60 * 3,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("TrackNetV3 đã chạy quá 3 giờ và bị dừng.") from exc

    if completed.returncode != 0:
        details = (completed.stderr or completed.stdout or "Không có log lỗi")[-5000:]
        raise RuntimeError("TrackNetV3 chạy thất bại:\n" + details)

    csv_path = output_dir / f"{video_path.stem}_ball.csv"
    if not csv_path.is_file():
        possible = list(output_dir.glob("*_ball.csv"))
        if possible:
            csv_path = possible[0]
        else:
            raise RuntimeError("TrackNetV3 chạy xong nhưng không tìm thấy file *_ball.csv.")

    points: List[Dict[str, Any]] = []
    with csv_path.open("r", newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        required = {"Frame", "X", "Y", "Visibility"}
        if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
            raise RuntimeError(f"CSV đầu ra không có đủ cột {sorted(required)}.")
        for row in reader:
            try:
                points.append({
                    "frame": int(float(row["Frame"])),
                    "x": float(row["X"]),
                    "y": float(row["Y"]),
                    "visibility": int(float(row["Visibility"])),
                })
            except (TypeError, ValueError):
                continue

    return {
        "model": "TrackNetV3 + InpaintNet",
        "fps": fps,
        "frame_count": frame_count,
        "width": width,
        "height": height,
        "points": points,
        "visible_points": sum(1 for p in points if p["visibility"] > 0 and p["x"] > 0 and p["y"] > 0),
        "elapsed_seconds": round(time.perf_counter() - started, 2),
        "device_note": "Thiết bị tính toán được chọn bởi PyTorch trong TrackNetV3.",
    }


@app.post("/analyze")
async def analyze(file: UploadFile = File(...)) -> Dict[str, Any]:
    status = model_status()
    if not status["ready"]:
        raise HTTPException(status_code=503, detail=status["message"])

    raw_name = Path(file.filename or "match.mp4").name
    suffix = Path(raw_name).suffix.lower()
    if suffix not in {".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v"}:
        suffix = ".mp4"

    with tempfile.TemporaryDirectory(prefix="rallyvision_") as temp_name:
        work_dir = Path(temp_name)
        video_path = work_dir / f"input_video{suffix}"
        output_dir = work_dir / "prediction"
        output_dir.mkdir(parents=True, exist_ok=True)

        total = 0
        try:
            with video_path.open("wb") as destination:
                while True:
                    chunk = await file.read(1024 * 1024)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > MAX_UPLOAD_BYTES:
                        raise HTTPException(status_code=413, detail="Video vượt quá giới hạn 2 GiB.")
                    destination.write(chunk)
        finally:
            await file.close()

        if total == 0:
            raise HTTPException(status_code=400, detail="Tệp video trống.")

        try:
            loop = asyncio.get_running_loop()
            result = await loop.run_in_executor(None, _run_inference, video_path, output_dir)
            result["upload_bytes"] = total
            return result
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        except Exception as exc:  # keep a clear diagnostic for local setup failures
            raise HTTPException(status_code=500, detail=f"Lỗi khi chạy TrackNetV3: {exc}") from exc
