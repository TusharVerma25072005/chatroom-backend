const { execFile } = require("child_process");
const path = require("path");

const PYTHON_SCRIPT = path.join(__dirname, "audio_feature_extractor.py");
const DEFAULT_SAMPLE_RATE = 8000;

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
