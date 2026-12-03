#!/usr/bin/env python3
"""Create lightly cleaned offline flood overlays without changing EE exports."""

import json
import math
from pathlib import Path
import shutil

import numpy as np
from PIL import Image
from scipy import ndimage


ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "data" / "events.json"
OUTPUT_FOLDER = "data/floods-connected"
GAP_RADIUS_PIXELS = 5
MIN_COMPONENT_PIXELS = 64
MIN_COMPONENT_RATIO = 0.01
FLOOD_COLOR = bytes.fromhex("0A6CFF")
FREQUENCY_COLORS = ("FFF3B0", "FDB863", "E66101", "8C2D04")


def read_rgba(path):
    with Image.open(path) as image:
        return np.asarray(image.convert("RGBA")).copy()


def clean_mask(image):
    mask = image[:, :, 3] > 0
    yy, xx = np.ogrid[-GAP_RADIUS_PIXELS:GAP_RADIUS_PIXELS + 1,
                      -GAP_RADIUS_PIXELS:GAP_RADIUS_PIXELS + 1]
    structure = xx * xx + yy * yy <= GAP_RADIUS_PIXELS * GAP_RADIUS_PIXELS
    closed = ndimage.binary_closing(mask, structure=structure, border_value=0)
    labels, _ = ndimage.label(closed, structure=np.ones((3, 3), dtype=bool))
    sizes = np.bincount(labels.ravel())
    cutoff = max(MIN_COMPONENT_PIXELS, math.ceil(int(closed.sum()) * MIN_COMPONENT_RATIO))
    keep = sizes >= cutoff
    keep[0] = False
    return keep[labels]


def save_event_mask(source, destination, mask):
    source_pixels = read_rgba(source)
    colors, counts = np.unique(source_pixels[source_pixels[:, :, 3] > 0, :3], axis=0, return_counts=True)
    color = colors[counts.argmax()] if len(colors) else np.frombuffer(FLOOD_COLOR, dtype=np.uint8)
    output = np.zeros_like(source_pixels)
    output[mask, :3] = color
    output[mask, 3] = 255
    Image.fromarray(output, "RGBA").save(destination, optimize=True)


def make_frequency(masks, destination):
    counts = np.sum(np.stack(masks, axis=0), axis=0).astype(np.uint8)
    colors = np.zeros((*counts.shape, 4), dtype=np.uint8)
    for count, hex_color in enumerate(FREQUENCY_COLORS, start=1):
        rgb = tuple(bytes.fromhex(hex_color))
        if count == 3:
            selected = (counts >= 3) & (counts <= 4)
        elif count == 4:
            selected = counts >= 5
        else:
            selected = counts == count
        colors[selected, :3] = rgb
        colors[selected, 3] = 255
    Image.fromarray(colors, "RGBA").save(destination, optimize=True)

    values = np.zeros((*counts.shape, 4), dtype=np.uint8)
    values[:, :, :3] = counts[:, :, None]
    values[:, :, 3] = 255
    Image.fromarray(values, "RGBA").save(destination.with_name("frequency_values.png"), optimize=True)


def main():
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    source_folder = ROOT / config.get("source_maps_folder", "data/floods")
    output_folder = ROOT / config.get("maps_folder", OUTPUT_FOLDER)
    output_folder.mkdir(parents=True, exist_ok=True)

    masks = []
    image_size = None
    for event in config["events"]:
        filename = f"{event['id']}.png"
        source = source_folder / filename
        if not source.is_file():
            raise FileNotFoundError(f"Missing exported flood map: {source}")
        source_image = read_rgba(source)
        if image_size is None:
            image_size = source_image.shape[:2]
        elif source_image.shape[:2] != image_size:
            raise ValueError(f"Map dimensions do not match: {source}")
        mask = clean_mask(source_image)
        save_event_mask(source, output_folder / filename, mask)
        masks.append(mask)
        print(f"{filename}: {int(mask.sum())} connected pixels")

    source = source_folder / "river.png"
    if not source.is_file():
        raise FileNotFoundError(f"Missing exported map: {source}")
    river = read_rgba(source)
    if river.shape[:2] != image_size:
        raise ValueError(f"Map dimensions do not match: {source}")
    shutil.copyfile(source, output_folder / "river.png")
    make_frequency(masks, output_folder / "frequency.png")
    print(f"Created cleaned offline maps in {output_folder}")


if __name__ == "__main__":
    main()
