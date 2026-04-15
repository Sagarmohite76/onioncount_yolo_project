import os
import io
import base64
import sys
import time

from fastapi import FastAPI, File, UploadFile, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware

import numpy as np
import cv2
from PIL import Image

# ── locate the best weights ──────────────────────────────────────────────────
BASE_DIR   = os.path.dirname(os.path.abspath(__file__))
SCRIPTS_DIR = os.path.join(BASE_DIR, "..", "scripts")

# Search for best.pt anywhere under scripts/runs
def find_best_weights(root: str) -> str | None:
    for dirpath, _, files in os.walk(root):
        if "best.pt" in files:
            return os.path.join(dirpath, "best.pt")
    return None

WEIGHTS_PATH = find_best_weights(os.path.join(SCRIPTS_DIR, "runs"))

# Fall back to yolov8n.pt (nano pretrained) if no custom weights found
if WEIGHTS_PATH is None:
    WEIGHTS_PATH = os.path.join(SCRIPTS_DIR, "yolov8n.pt")

# ── FastAPI app ───────────────────────────────────────────────────────────────
app = FastAPI(
    title="Onion Detector API",
    description="YOLOv8-powered onion detection & counting",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve static files (HTML / CSS / JS)
STATIC_DIR = os.path.join(BASE_DIR, "static")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# ── lazy-load YOLO model ──────────────────────────────────────────────────────
_model = None

def get_model():
    global _model
    if _model is None:
        from ultralytics import YOLO
        _model = YOLO(WEIGHTS_PATH)
    return _model

@app.on_event("startup")
async def startup_event():
    print(f"🚀 Application starting... pre-loading YOLO model from {WEIGHTS_PATH}")
    get_model()
    print("✅ Model loaded and ready for inference.")


# ── routes ────────────────────────────────────────────────────────────────────
@app.get("/favicon.ico", include_in_schema=False)
async def favicon():
    return FileResponse(os.path.join(STATIC_DIR, "favicon.png"))


@app.get("/", response_class=HTMLResponse)
async def index():
    html_path = os.path.join(STATIC_DIR, "index.html")
    with open(html_path, "r", encoding="utf-8") as f:
        return HTMLResponse(content=f.read())


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "weights": WEIGHTS_PATH,
        "weights_exist": os.path.isfile(WEIGHTS_PATH),
    }


@app.post("/detect")
async def detect(file: UploadFile = File(...), conf: float = 0.25):
    # Validate image type
    if file.content_type not in ("image/jpeg", "image/png", "image/jpg", "image/webp"):
        raise HTTPException(status_code=400, detail="Only JPEG / PNG / WebP images are supported.")

    contents = await file.read()

    # Decode image
    nparr = np.frombuffer(contents, np.uint8)
    img   = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Could not decode image.")

    print(f"📸 Received detection request. File: {file.filename}, Type: {file.content_type}")
    t_start = time.perf_counter()

    model   = get_model()
    print(f"🧠 Running YOLOv8 inference (conf={conf})...")
    results = model.predict(source=img, conf=conf, verbose=False)

    t_elapsed = round((time.perf_counter() - t_start) * 1000, 1)  # ms
    print(f"⚡ Inference complete in {t_elapsed}ms. Count: {len(results[0].boxes)}")

    boxes    = results[0].boxes
    count    = len(boxes)

    # Build per-detection list
    detections = []
    for box in boxes:
        conf  = float(box.conf[0])
        xyxy  = box.xyxy[0].tolist()
        cls   = int(box.cls[0])
        label = model.names.get(cls, str(cls))
        detections.append({
            "label": label,
            "confidence": round(conf, 3),
            "bbox": [round(v, 1) for v in xyxy],
        })

    # Annotated image → base64
    annotated = results[0].plot()
    _, buffer  = cv2.imencode(".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, 90])
    img_b64    = base64.b64encode(buffer).decode("utf-8")

    return JSONResponse({
        "onion_count":  count,
        "inference_ms": t_elapsed,
        "detections":   detections,
        "image_b64":    img_b64,
        "weights_used": os.path.basename(os.path.dirname(os.path.dirname(WEIGHTS_PATH)))
                        if "runs" in WEIGHTS_PATH else os.path.basename(WEIGHTS_PATH),
    })
