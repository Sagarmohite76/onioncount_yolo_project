#!/usr/bin/env bash
# exit on error
set -o errexit

# Upgrade pip
python -m pip install --upgrade pip

# Install dependencies
pip install -r requirements.txt

# Pre-download YOLO weights
python -c "from ultralytics import YOLO; YOLO('yolov8n.pt')"
