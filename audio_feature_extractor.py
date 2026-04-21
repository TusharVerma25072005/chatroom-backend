import sys
import json
import wave
import numpy as np
import os
import subprocess


def to_wav(input_path):
    """Convert any audio format to WAV using ffmpeg. Returns (wav_path, is_temp)."""
    ext = os.path.splitext(input_path)[1].lower()
    if ext == ".wav":
        return input_path, False

    wav_path = input_path + ".tmp.wav"
    result = subprocess.run(
        [
            "ffmpeg", "-i", input_path,
            "-ar", "44100", "-ac", "1", "-sample_fmt", "s16",
            "-y", wav_path,
        ],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg conversion failed: {result.stderr}")
    return wav_path, True


def read_wav(file_path):
    """Read WAV file -> (float64 mono samples, sample_rate)."""
    with wave.open(file_path, "rb") as wf:
        n_ch = wf.getnchannels()
        sw = wf.getsampwidth()
        rate = wf.getframerate()
        raw = wf.readframes(wf.getnframes())

    dt = {1: np.uint8, 2: np.int16, 4: np.int32}.get(sw, np.int16)
    samples = np.frombuffer(raw, dtype=dt).astype(np.float64)

    if n_ch > 1:
        samples = samples.reshape(-1, n_ch).mean(axis=1)

    return samples, rate


def extract_features(file_path):
    """Extract two features: duration (seconds) and RMS energy."""
    wav_path, tmp = to_wav(file_path)
    try:
        samples, rate = read_wav(wav_path)
    finally:
        if tmp and os.path.exists(wav_path):
            os.remove(wav_path)

    duration = len(samples) / rate if rate else 0

    # Normalise int16 range to [-1, 1] for consistent RMS
    norm = samples / 32768.0
    rms = float(np.sqrt(np.mean(norm ** 2)))

    return {
        "fileSize": os.path.getsize(file_path),
        "duration": round(duration, 2),
        "sampleRate": rate,
        "rmsEnergy": round(rms, 4),
    }


def feature_match(orig, comp):
    """Compute match percentage between two scalar values (0-100)."""
    if orig == 0:
        return 100.0 if comp == 0 else 0.0
    return max(0.0, (1 - abs(orig - comp) / abs(orig)) * 100)


def main():
    if len(sys.argv) < 3:
        print(
            json.dumps(
                {
                    "error": "Usage: python audio_feature_extractor.py "
                    "<original> <compressed_output> [target_sample_rate]"
                }
            )
        )
        sys.exit(1)

    original_path = sys.argv[1]
    compressed_path = sys.argv[2]
    target_rate = int(sys.argv[3]) if len(sys.argv) > 3 else 8000

    try:
        # 1 ── Extract original features
        original_features = extract_features(original_path)

        # 2 ── Read raw samples (convert to WAV first if needed)
        wav_path, tmp = to_wav(original_path)
        try:
            samples, orig_rate = read_wav(wav_path)
        finally:
            if tmp and os.path.exists(wav_path):
                os.remove(wav_path)

        # 3 ── Compress: downsample to target_rate + force mono
        if orig_rate > target_rate:
            ratio = orig_rate / target_rate
            indices = np.arange(0, len(samples), ratio).astype(int)
            indices = indices[indices < len(samples)]
            samples = samples[indices]
        actual_rate = min(orig_rate, target_rate)

        samples_int = np.clip(samples, -32768, 32767).astype(np.int16)

        with wave.open(compressed_path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)  # 16-bit
            wf.setframerate(actual_rate)
            wf.writeframes(samples_int.tobytes())

        # 4 ── Extract compressed features
        compressed_features = extract_features(compressed_path)

        # 5 ── Compare the two features
        dur_match = feature_match(
            original_features["duration"], compressed_features["duration"]
        )
        rms_match = feature_match(
            original_features["rmsEnergy"], compressed_features["rmsEnergy"]
        )
        overall = dur_match * 0.5 + rms_match * 0.5

        size_ratio = round(
            original_features["fileSize"] / max(compressed_features["fileSize"], 1), 2
        )

        result = {
            "originalFeatures": original_features,
            "compressedFeatures": compressed_features,
            "comparison": {
                "compressionRatio": size_ratio,
                "sizeSaved": original_features["fileSize"]
                - compressed_features["fileSize"],
                "featureMatch": {
                    "duration": round(dur_match, 2),
                    "rmsEnergy": round(rms_match, 2),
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
