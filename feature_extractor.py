import sys
import json
import cv2
import numpy as np
import os


def extract_features(image_path):
    img = cv2.imread(image_path)
    if img is None:
        raise ValueError(f"Could not read image: {image_path}")

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    h, w = img.shape[:2]
    file_size = os.path.getsize(image_path)

    # Sharpness - Laplacian variance
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())

    # Average brightness
    brightness = float(np.mean(gray))

    # Contrast - standard deviation of grayscale
    contrast = float(np.std(gray))

    # Edge density - Canny edges / total pixels
    edges = cv2.Canny(gray, 100, 200)
    edge_density = float(np.count_nonzero(edges) / (w * h))

    return {
        "width": w,
        "height": h,
        "fileSize": file_size,
        "sharpness": round(sharpness, 2),
        "brightness": round(brightness, 2),
        "contrast": round(contrast, 2),
        "edgeDensity": round(edge_density, 4),
    }


def feature_match(orig, comp):
    """Compute match % between two values (0-100)."""
    if orig == 0:
        return 100.0 if comp == 0 else 0.0
    return max(0, (1 - abs(orig - comp) / abs(orig)) * 100)


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Usage: python feature_extractor.py <original> <compressed_output> [quality]"}))
        sys.exit(1)

    original_path = sys.argv[1]
    compressed_path = sys.argv[2]
    quality = int(sys.argv[3]) if len(sys.argv) > 3 else 30

    try:
        img = cv2.imread(original_path)
        if img is None:
            raise ValueError(f"Could not read image: {original_path}")

        # Extract original features
        original_features = extract_features(original_path)

        # Compress
        _, encoded = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
        with open(compressed_path, "wb") as f:
            f.write(encoded.tobytes())

        # Extract compressed features
        compressed_features = extract_features(compressed_path)

        # PSNR
        img2 = cv2.imread(compressed_path)
        if img.shape != img2.shape:
            img2 = cv2.resize(img2, (img.shape[1], img.shape[0]))
        psnr = round(cv2.PSNR(img, img2), 2)

        # Per-feature match
        sharpness_match = feature_match(original_features["sharpness"], compressed_features["sharpness"])
        brightness_match = feature_match(original_features["brightness"], compressed_features["brightness"])
        contrast_match = feature_match(original_features["contrast"], compressed_features["contrast"])
        edge_match = feature_match(original_features["edgeDensity"], compressed_features["edgeDensity"])

        # Weighted overall match
        overall = (
            sharpness_match * 0.35
            + brightness_match * 0.20
            + contrast_match * 0.20
            + edge_match * 0.25
        )

        # Compression ratio
        size_ratio = round(original_features["fileSize"] / max(compressed_features["fileSize"], 1), 2)

        result = {
            "originalFeatures": original_features,
            "compressedFeatures": compressed_features,
            "comparison": {
                "psnr": psnr,
                "compressionRatio": size_ratio,
                "sizeSaved": original_features["fileSize"] - compressed_features["fileSize"],
                "featureMatch": {
                    "sharpness": round(sharpness_match, 2),
                    "brightness": round(brightness_match, 2),
                    "contrast": round(contrast_match, 2),
                    "edgeDensity": round(edge_match, 2),
                },
                "matchingPercentage": round(overall, 2),
            },
        }

        print(json.dumps(result))

    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
