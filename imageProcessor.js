const { execFile } = require("child_process");
const path = require("path");
const fs = require("fs");

const PYTHON_SCRIPT = path.join(__dirname, "feature_extractor.py");
const DEFAULT_QUALITY = 30;

/**
 * Process an image: extract features, compress, re-extract, compare.
 * Calls the Python/OpenCV script and returns the full analysis.
 *
 * @param {string} originalPath  - Absolute path to the original image file
 * @param {string} compressedPath - Absolute path where compressed image will be saved
 * @param {number} quality - JPEG compression quality (1-100, lower = more compression)
 * @returns {Promise<object>} - { originalFeatures, compressedFeatures, comparison }
 */
function processImage(originalPath, compressedPath, quality = DEFAULT_QUALITY) {
  return new Promise((resolve, reject) => {
    execFile(
      "python",
      [PYTHON_SCRIPT, originalPath, compressedPath, quality.toString()],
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

module.exports = { processImage };
