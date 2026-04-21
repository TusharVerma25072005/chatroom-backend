const { execFile } = require("child_process");
const path = require("path");

const PYTHON_SCRIPT = path.join(__dirname, "audio_feature_extractor.py");
const DEFAULT_SAMPLE_RATE = 8000;

/**
 * Process an audio file: extract features, compress (downsample + mono), re-extract, compare.
 *
 * @param {string} originalPath     - Absolute path to the original audio file
 * @param {string} compressedPath   - Absolute path where compressed WAV will be saved
 * @param {number} targetSampleRate - Target sample rate for compression (default 8000 Hz)
 * @returns {Promise<object>}       - { originalFeatures, compressedFeatures, comparison }
 */
function processAudio(
  originalPath,
  compressedPath,
  targetSampleRate = DEFAULT_SAMPLE_RATE
) {
  return new Promise((resolve, reject) => {
    execFile(
      "python",
      [
        PYTHON_SCRIPT,
        originalPath,
        compressedPath,
        targetSampleRate.toString(),
      ],
      { maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            new Error(`Python script error: ${error.message}\n${stderr}`)
          );
          return;
        }

        try {
          const result = JSON.parse(stdout.trim());
          if (result.error) {
            reject(new Error(result.error));
          } else {
            resolve(result);
          }
        } catch (e) {
          reject(
            new Error(`Failed to parse Python output: ${stdout}\n${stderr}`)
          );
        }
      }
    );
  });
}

module.exports = { processAudio };
